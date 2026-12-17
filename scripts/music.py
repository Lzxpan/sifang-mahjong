"""Ten original instrumental loops. Render with python3, numpy and FFmpeg."""
import numpy as np
from pathlib import Path
import subprocess
rate=32000
# tonic, scale, pulse, signature, melody, bass degrees, timbre (partials and decay), syncopation
songs=[
 (62,[0,2,4,7,9],81,4,[0,1,2,4,3,4,5,2,1,3,4,2,1,0,-1,0],[0,-2,1,-1], [1,.52,.26,.08,.15],2.9,.05),
 (64,[0,1,5,7,8],72,4,[0,2,1,0,3,5,4,3,2,3,1,2,0,-2,-1,0],[0,2,-2,0],[1,.4,.36,.23,.1,.06],3.5,0),
 (60,[0,1,4,5,7,8,11],92,4,[4,6,7,5,4,3,2,4,3,1,2,3,4,2,1,0],[0,3,0,4],[1,.64,.38,.29,.2,.18,.15],2.5,.08),
 (62,[0,2,3,6,7,8,10],76,4,[4,5,4,2,1,2,0,-1,0,2,3,4,6,5,4,0],[0,-2,3,4],[1,.27,.17,.12],2.75,.06),
 (65,[0,2,4,7,9],100,4,[3,1,2,0,1,3,4,5,3,1,4,2,3,2,1,0],[0,1,3,-1],[1,.6,.2,.13,.08],4.1,.11),
 (62,[0,2,3,5,7,9,10],90,3,[0,2,4,3,1,2,0,-2,-1,0,2,3],[0,-3,1,-3],[1,.6,.15,.08],3.4,0),
 (65,[0,2,4,5,7,9,11],94,3,[4,7,6,5,4,2,3,5,4,2,1,0],[0,3,1,4],[1,.32,.18,.042],2.3,0),
 (60,[0,2,3,4,5,7,9,10],88,4,[0,2,3,5,7,6,5,3,4,0,2,3,5,3,1,0],[0,-2,4,5],[1,.45,.09,.2],3.1,.17),
 (64,[0,2,4,5,7,9,11],104,4,[0,2,4,2,5,3,4,6,7,6,3,2,1,4,1,0],[0,-1,-2,4],[1,.26,.25,.07],3.4,.05),
 (67,[0,2,4,7,9],86,4,[2,3,4,3,2,0,-1,1,2,3,5,4,2,1,2,0],[0,-1,-2,-1],[1,.26,.18,.1,.12],4.4,.1)]
for idx,(root,scale,bpm,bars,motif,roots,partials,decay,swing) in enumerate(songs):
 beat=60/bpm
 size=round(beat*bars*16*rate)
 out=np.zeros((size,2))
 rng=np.random.default_rng(35+idx)
 def mix(a,t,pan):
    z=np.array([1-pan,1+pan])*a[:,None]
    k=round(t*beat*rate)%size
    n=min(len(z),size-k)
    out[k:k+n]+=z[:n]
    out[:len(z)-n]+=z[n:]
 def note(pos,k,duration,volume,pan=0,voice='lead'):
    octave,n=divmod(k,len(scale))
    freq=440*2**((root+scale[n]+octave*12-69)/12)
    t=np.arange(int(duration*rate*beat))/rate
    y=t*freq*2*np.pi
    if voice=='bow':
        y+=.09*np.sin(34*t)
        tone=(np.sin(y)+.22*np.sin(2*y)+.15*np.sin(3*y))*np.maximum(0,np.sin(np.pi*t/t[-1]))**1.4
    else:
        tone=0
        for j,amp in enumerate(partials if voice=='lead' else [1,.32,.12]):
            tone=tone+amp*np.sin((j+1)*y*(1+.0001*j*j))*np.exp(-t*(decay+.85*j))
        tone=tone*np.minimum(1,t*160)*np.minimum(1,(t[-1]-t)*10)
    mix(tone*volume*rng.uniform(.92,1.08),pos,pan)
 N=len(scale)
 for b in range(16):
    t=b*bars
    r=roots[b%4] if b!=15 else 0
    note(t,r-2*N,3,.44,0,'bass')
    note(t+bars/2,r-2*N+(3 if N==5 else 4),1.4,.26,0,'bass')
    for d in (0,2,3 if N==5 else 4):note(t,r-N+d,bars+.6,.065,.3,'bow')
    for j in range(bars):
        step=(b%4)*bars+j
        k=motif[step]+([0,2,-2,0][b//4] if j else 0)
        if b==15:k=0
        if j==0 or j!=bars-1 or b%2==0:
            note(t+j+swing*(j%2),k,2.7,.28,-.12,'bow' if idx in (1,3,6) and b//4==2 else 'lead')
        if b!=15 and (step+idx)%4==1:note(t+j+.5+swing,k+1,1.6,.14,-.15)
        note(t+j+.505+swing,r-N+[0,2,N-2,2][j],1.7,.13,.29)
        if idx in (2,3,4,7,8,9):
            x=np.arange(5400)/rate
            mix(.18*np.sin(2*np.pi*(104*x-0.9*np.exp(-42*x)))*np.exp(-22*x),t+j,0)
            mix(rng.normal(0,.036,len(x))*np.exp(-45*x),t+j+.5+swing,-.28)
 for time,gain in [(.11,.13),(.189,.09),(.321,.07),(.512,.04)]:out+=np.roll(out[:,::-1],int(time*rate),axis=0)*gain
 audio=np.tanh(out*.82).astype('float32')
 subprocess.run(['ffmpeg','-y','-v','error','-f','f32le','-ar',str(rate),'-ac','2','-i','-','-b:a','96k',str(Path(__file__).resolve().parents[1]/'public/music'/f'{idx}.mp3')],input=audio.tobytes(),check=True)
