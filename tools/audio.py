from pathlib import Path
import subprocess, wave, numpy as np
sizes={88:'day',60:'night',38:'deep',42:'storm',30:'water',12:'galley',15:'engine',20:'rain',1:'step',2:'chop',3:'splash',4:'reel',6:'breath'}
ff=Path('node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe').resolve()
for p in Path('originals').glob('*.wav'):
    with wave.open(str(p)) as f:
        dt=round(f.getnframes()/f.getframerate())
        buf=np.frombuffer(f.readframes(f.getnframes()),dtype=np.int16).astype('f')/32768
    name=sizes[dt]
    assert p.with_suffix('.dat').exists()
    print(name,dt,round(float(np.abs(buf).max()),3),round(float((buf**2).mean()**.5),4))
    target=Path('public/audio/'+name+'.mp3')
    if target.exists():continue
    subprocess.run([ff,'-v','error','-n','-i',p,'-codec:a','libmp3lame','-q:a','2',target],check=True)
    subprocess.run([ff,'-v','error','-i',target,'-f','null','-'],check=True)
