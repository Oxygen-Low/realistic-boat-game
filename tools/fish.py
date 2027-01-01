"""Bake the downloadable Artec scan into a game asset. Run with Blender in background."""
from pathlib import Path
import bpy, numpy as np
bpy.ops.wm.read_factory_settings(use_empty=True)
source=next(Path('originals/fish').rglob('Fish.obj')).resolve()
bpy.ops.wm.obj_import(filepath=str(source),forward_axis='NEGATIVE_Y',up_axis='Z')
fish=bpy.context.active_object
bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
data=fish.data
pts=np.array([v.co[:] for v in data.vertices])
w,axes=np.linalg.eigh(np.cov(pts.T))
long=axes[:,2]; up=axes[:,1]
if long[0]>0: long*=-1
if up[1]<0: up*=-1
basis=np.stack([long,np.cross(up,long),up],axis=1)
pts=pts@basis
pts-=.5*(pts.min(0)+pts.max(0))
pts*=.51/np.ptp(pts[:,0])
data.vertices.foreach_set('co',pts.flatten().astype('f'))
mod=fish.modifiers.new('Preserve anatomical detail','DECIMATE')
mod.ratio=.132
bpy.ops.object.modifier_apply(modifier=mod.name)
bpy.ops.object.shade_smooth()
for m in fish.data.materials:
    for n in m.node_tree.nodes:
        if n.type=='BSDF_PRINCIPLED':
            n.inputs['Roughness'].default_value=.25
            n.inputs['Coat Weight'].default_value=.38
        if n.type=='TEX_IMAGE' and (not n.image or not n.image.has_data):
            n.image=bpy.data.images.load(str(source.parent/'Fish_0.jpg'))
fish.shape_key_add(name='Basis')
for name in ['tail','gills','fins']:
    shape=fish.shape_key_add(name=name)
    for v in shape.data:
        x,y,z=v.co
        s=x+.255
        if name=='tail':
            v.co.y+=.103*(s/.51)**3-.007*np.sin(8*s)
            v.co.x-=.022*(s/.51)**4
        elif name=='gills':
            v.co.y+=.14*y*np.exp(-((s-.107)/.028)**2)
            v.co.z-=.005*np.exp(-(s/.047)**2)*float(z<0)
        else:
            v.co.z+=.009*np.exp(-((s-.288)/.058)**2)*max(0,z/.05)**2
            v.co.y+=.12*y*np.exp(-((s-.155)/.052)**2)*max(0,-z/.032)**2
fish.name='Ocean fish'
print('Fish material',fish.data.materials[:],fish.dimensions[:])
bpy.ops.export_scene.gltf(filepath=str(Path('public/fish/ocean.glb').resolve()),export_format='GLB',export_image_format='JPEG',export_image_quality=96,export_morph=True,export_morph_normal=False, export_yup=True)
