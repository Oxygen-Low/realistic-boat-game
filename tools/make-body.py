"""Pack MakeHuman CC0 model data into the game's indexed GPU skinning format.

Run from the project root with Python, numpy and the project's FFmpeg installed.
Fetches only the published CC0 archives. The game itself works offline.
"""
from collections import defaultdict
import json
from pathlib import Path
import re
import struct
import subprocess
from urllib.request import urlretrieve
from zipfile import ZipFile

import numpy as np

WORK = Path("node_modules/.body-work")
OUT = Path("public/body")
WORK.mkdir(exist_ok=True, parents=True)
OUT.mkdir(exist_ok=True, parents=True)
RAW = "https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/"
PACK = "https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip"


def source(path):
    cached = WORK / Path(path).name
    if not cached.is_file():
        urlretrieve(PACK if path == "mh.zip" else RAW + path, cached)
    return cached


def obj(text):
    pos, uv, faces = [], [], defaultdict(list)
    group = ""
    for line in text.splitlines():
        if line.startswith("v "):
            pos.append(line.split()[1:4])
        elif line.startswith("vt "):
            uv.append(line.split()[1:3])
        elif line.startswith("g "):
            group = line.split()[1]
        elif line.startswith("f "):
            face = [tuple(int(x)-1 for x in v.split("/")[:2]) for v in line.split()[1:]]
            faces[group].append(face)
    return np.array(pos, float), np.array(uv, float), faces


archive = ZipFile(source("mh.zip"))
rig = json.loads(source("rigs/default.mhskel").read_text())
raw_weights = json.loads(source("rigs/default_weights.mhw").read_text())["weights"]
base, uv, faces = obj(source("3dobjs/base.obj").read_text())
for row in source("targets/macrodetails/caucasian-male-young.target").read_text().splitlines():
    if row and row[0].isdigit():
        i, *offset = row.split()
        base[int(i)] += np.array(offset, float)


def world(v):
    # MakeHuman uses decimetres and its lateral axis is opposite Babylon's.
    return v * [-.1, .1, .1] + [0, .842, -.093]


names = ["hips", "torso"]
joints = {}
for side in [".L", ".R"]:
    names += [n + side for n in ["shoulder", "upper", "fore", "twist", "hand",
                                 "thigh", "shin", "foot"]]
    names += [f"finger{digit}-{link}{side}" for digit in range(1, 6) for link in range(1, 4)]
    for name, bone in rig["bones"].items():
        if name.endswith(side) and name.startswith(("finger", "wrist", "lowerarm01",
                                                    "upperarm01", "upperleg01", "lowerleg01", "foot")):
            joints[name] = world(base[rig["joints"][bone["head"]]].mean(axis=0)).round(6).tolist()
names.append("head")


def compact(name):
    side = name[-2:]
    if name.startswith("finger"):
        return name
    for prefix, target in (("shoulder", "shoulder"), ("upperarm", "upper"),
                           ("lowerarm01", "fore"), ("lowerarm02", "twist"),
                           ("upperleg", "thigh"), ("lowerleg", "shin"),
                           ("foot", "foot"), ("toe", "foot"),
                           ("wrist", "hand"), ("metacarpal", "hand")):
        if name.startswith(prefix):
            return target + side
    return "hips" if name.startswith(("root", "pelvis", "spine05")) else "torso"


weights = np.zeros((len(base), len(names)))
for name, pairs in raw_weights.items():
    for i, weight in pairs:
        weights[i, names.index(compact(name))] += weight

data = bytearray()
meshes = {}


def subdivide(pos, tex, polygons, influence, cloth):
    """Catmull-Clark on the original quad cage, prior to splitting UV seams."""
    edge_faces, neighbors, incident = defaultdict(list), defaultdict(set), defaultdict(list)
    points = np.hstack((pos, influence))
    centers, uvs, quads = [], list(tex), []
    for f, face in enumerate(polygons):
        centers.append(points[[a for a, _ in face]].mean(axis=0))
        for j, (a, _) in enumerate(face):
            b = face[j-1][0]
            edge_faces[tuple(sorted((a, b)))].append(f)
            neighbors[a].add(b)
            neighbors[b].add(a)
            incident[a].append(f)

    centers = np.asarray(centers)
    # Remove high-frequency weight variation around the cuff and elbow. The
    # torso and lower garment retain their original fitted skin weights.
    if cloth:
        for _ in range(3):
            old = points.copy()
            for i, adj in neighbors.items():
                if abs(pos[i, 0]) > 2.24 and pos[i, 1] > 1.7:
                    mean = old[list(adj)].mean(axis=0)
                    points[i, 3:] += .51*(mean[3:] - old[i, 3:])
                    points[i, :3] += .095*(mean[:3] - old[i, :3])
        centers = np.array([points[[a for a, _ in face]].mean(axis=0) for face in polygons])

    ids, borders, edges = {}, defaultdict(list), []
    for (a, b), linked in edge_faces.items():
        ids[(a, b)] = len(points) + len(centers) + len(edges)
        if len(linked) == 2:
            edges.append((points[a] + points[b] + centers[linked].sum(axis=0))*.25)
        else:
            edges.append((points[a] + points[b])*.5)
            borders[a].append(b)
            borders[b].append(a)
    output = np.vstack((points, centers, edges))
    for i, adj in neighbors.items():
        if i in borders:
            output[i] = .75*points[i] + .25*points[borders[i]].mean(axis=0)
        else:
            n = len(adj)
            output[i] = ((n-2)*points[i] + points[list(adj)].mean(axis=0)
                         + centers[incident[i]].mean(axis=0))/n
    texture_edges = {}
    for f, face in enumerate(polygons):
        center = len(points)+f, len(uvs)
        uvs.append(tex[[i for _, i in face]].mean(axis=0))
        midpoints = []
        for j, (a, t) in enumerate(face):
            b, u = face[j-1]
            key = tuple(sorted((t, u)))
            if key not in texture_edges:
                texture_edges[key] = len(uvs)
                uvs.append(.5*(tex[t]+tex[u]))
            midpoints.append((ids[tuple(sorted((a, b)))], texture_edges[key]))
        for j in range(len(face)):
            quads.append([face[j-1], midpoints[j], center, midpoints[j-1]])
    return output[:, :3], np.array(uvs), quads, output[:, 3:]


def pack(name, pos, tex, polygons, influence):
    if name in ("deck", "hands"):
        pos, tex, polygons, influence = subdivide(pos, tex, polygons, influence, name == "deck")
    # Split UV seams only after computing smooth weighted vertex normals.
    index, tris = {}, []
    for face in polygons:
        row = [index.setdefault(vertex, len(index)) for vertex in face]
        for j in range(1, len(row)-1):
            tris.append((row[0], row[j], row[j+1]))
    assert len(index) < 65536
    ix = np.array(tris, dtype="<u2")
    vi, ti = np.array(list(index)).T
    p = world(pos)
    a, b, c = vi[ix].T
    n = np.cross(p[c] - p[a], p[b] - p[a])
    normal = np.zeros_like(p)
    for group in (a, b, c):
        np.add.at(normal, group, n)
    normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-8)
    w = np.maximum(influence[vi], 0)
    indices = np.argsort(-w, axis=1)[:, :4]
    w = np.take_along_axis(w, indices, axis=1)
    w /= w.sum(axis=1, keepdims=True)
    meshes[name] = [len(data), len(vi), ix.size]
    for attr in (p[vi], normal[vi], tex[ti], indices, w):
        assert np.isfinite(attr).all()
        data.extend(np.asarray(attr, dtype="<f4").tobytes())
    data.extend(ix.tobytes())
    data.extend(bytes(-len(data) % 4))
    print(name, len(vi), "vertices,", len(ix), "triangles")


def garment(name, asset, folder="clothes"):
    prefix = f"{folder}/{asset}/{asset}"
    cfg = archive.read(prefix + ".mhclo").decode("utf-8", errors="replace")
    _, tex, groups = obj(archive.read(prefix + ".obj").decode("utf-8", errors="replace"))
    scale = np.ones(3)
    for axis, i, j, den in re.findall(r"([xyz])_scale (\d+) (\d+) ([\d.]+)", cfg):
        d = "xyz".index(axis)
        scale[d] = abs(base[int(i), d] - base[int(j), d]) / float(den)
    # The .mhclo stores three barycentric weights and the rest-space offset
    # relative to the body surface, which gives the cloth its own volume.
    lines = cfg.split("verts 0")[1].split("delete_verts")[0].splitlines()
    rows = np.array([row.split() for row in lines if row.strip() and row.lstrip()[0].isdigit()], float)
    ids = rows[:, :3].astype(int)
    pos = (base[ids] * rows[:, 3:6, None]).sum(axis=1) + rows[:, 6:9] * scale
    skin = (weights[ids] * rows[:, 3:6, None]).sum(axis=1)
    pack(name, pos, tex, [face for group in groups.values() for face in group], skin)


garment("deck", "male_casualsuit01")
garment("shoes", "shoes05")
pack("dive", base, uv, [face for face in faces["helper-tights"]
                       if np.mean([base[v, 1] for v, _ in face]) < 6.65], weights)
# Export just the visible skin. Both sleeve cuffs overlap these wrist loops.
hands = [face for face in faces["body"] if all(abs(base[v, 0]) > 4.17 for v, _ in face)]
# The lower arm and hand UV islands are separate on the source texture.
uv_hand = uv.copy()
for i in {t for f in hands for _, t in f}:
    x, y = uv[i] * [2048, -2048] + [0, 2048]
    if y > 1500:
        x, y = x - 640, y - 1632
    else:
        x, y = (x if x < 1024 else x - 1024), y + 176
    assert 0 < x < 960 and 0 < y < 704
    uv_hand[i] = [x / 960, 1 - y / 704]
pack("hands", base, uv_hand, hands, weights)

# Secondary passes use the same fitted base as the body. Blend the neckline
# from the top of the shirt to the base of the jaw for pitch and swim motion.
head = [face for face in faces["body"]
        if all(base[v, 1] > 6.05 and abs(base[v, 0]) < 1.19 for v, _ in face)]
uv_head = uv.copy()
for i in {t for f in head for _, t in f}:
    x, y = uv[i] * [2048, -2048] + [0, 2048]
    if x > 1260:
        x, y = x - 1280, y - 352
    elif x > 430:
        x, y = x - 432, y + 1696
    else:
        y += 2080 - 704
    assert 0 < x < 768 and 0 < y < 2336
    uv_head[i] = [x / 768, 1 - y / 2336]
head_amount = np.clip((base[:, 1] - 6.26) / .84, 0, 1)
weights *= 1 - head_amount[:, None]
weights[:, names.index("head")] = head_amount
pack("head", base, uv_head, head, weights)
garment("hair", "short02", "hair")
garment("eyes", "high-poly", "eyes")
garment("brows", "eyebrow001", "eyebrows")

meta = json.dumps(dict(names=names, joints=joints, meshes=meshes), separators=(",", ":")).encode()
meta += b" " * (-len(meta) % 4)
(OUT / "sailor.bin").write_bytes(struct.pack("<I", len(meta)) + meta + data)

ffmpeg = subprocess.check_output(["node", "-p", "require('@ffmpeg-installer/ffmpeg').path"], text=True).strip()


def texture(path, name, filters=()):
    subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", "pipe:0",
                    *filters, "-quality", "93", str(OUT / (name + ".webp"))],
                   input=archive.read(path + ".png"), check=True)


texture("clothes/male_casualsuit01/male_casualsuit01_diffuse", "deck")
texture("clothes/male_casualsuit01/male_casualsuit01_normal", "thread")
texture("clothes/male_casualsuit01/male_casualsuit01_ao", "seams")
texture("clothes/shoes05/shoes05_diffuse", "shoes")
texture("skins/young_caucasian_male/young_lightskinned_male_diffuse", "hands",
        ["-filter_complex", "split=3[a][b][c];[a]crop=960:416:640:1632[top];"
         "[b]crop=256:288:0:240[left];[c]crop=704:288:1280:240[right];"
         "[left][right]hstack[bottom];[top][bottom]vstack"])
texture("skins/young_caucasian_male/young_lightskinned_male_diffuse", "head",
        ["-filter_complex", "split=3[a][b][c];[a]crop=768:1696:1280:352[face];"
         "[b]crop=768:384:432:0[neck];[c]crop=768:256:0:704[mouth];"
         "[face][neck][mouth]vstack=inputs=3"])
texture("hair/short02/short02_diffuse", "hair", ["-vf", "scale=768:-1"])
texture("eyes/materials/brown_eye", "eyes", ["-vf", "scale=512:-1"])
texture("eyebrows/eyebrow001/eyebrow001", "brows")


def micro_surface():
    """Generate a repeatable, tileable tangent-space relief and pore mask."""
    rng = np.random.default_rng(7691)
    size = 512
    y, x = np.mgrid[0:size, 0:size] / size

    def noise(count):
        grid = rng.standard_normal((count, count))
        ix, iy = (x*count).astype(int), (y*count).astype(int)
        u, v = x*count-ix, y*count-iy
        u, v = u*u*(3-2*u), v*v*(3-2*v)
        a = grid[iy, ix]*(1-u) + grid[iy, (ix+1) % count]*u
        b = grid[(iy+1) % count, ix]*(1-u) + grid[(iy+1) % count, (ix+1) % count]*u
        return a*(1-v) + b*v

    grain, pores, warp = noise(158), noise(304), noise(24)
    folds = np.exp(-np.abs(noise(55) + .21*grain)*6)
    height = .19*grain + .17*pores + .31*warp - .42*folds
    dx, dy = [np.roll(height, 1, axis=a) - np.roll(height, -1, axis=a) for a in (1, 0)]
    n = np.dstack((dx, -dy, np.full_like(dx, 1.42)))
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    rough = np.clip(.824 + .072*warp + .1*grain + .065*folds, .5, 1)
    for name, attr in (("pores", n*.5+.5), ("skin-roughness", np.dstack((rough,)*3))):
        subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo",
                        "-pix_fmt", "rgb24", "-s", f"{size}x{size}", "-i", "pipe:0", "-quality",
                        "96", str(OUT / (name+".webp"))], input=(attr*255).astype("uint8").tobytes(), check=True)


micro_surface()
