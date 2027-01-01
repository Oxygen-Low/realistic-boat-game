import numpy as np
v = np.asarray([line.split()[1:4] for line in open('originals/fish/Fish obj/Fish.obj') if line.startswith('v ')],float)
val,axes=np.linalg.eigh(np.cov(v.T))
print(v.shape,axes, v.min(0),v.max(0))
v=(v-v.mean(0)) @ axes[:,::-1]
print(v.min(0),v.max(0))
for i in [1,2]:
 hist,_a,_b=np.histogram2d(v[:,0],v[:,i],bins=(94,16))
 for row in hist.T[::-1]:print(''.join(' .oO#'[min(int(x/55),4)] if x else ' ' for x in row))
