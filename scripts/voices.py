"""Offline rendering. Set MODEL_DIR to a Kokoro ONNX directory with config.json and 8 Mandarin voices."""
import os, json, glob, subprocess, pathlib
import numpy as np
import onnxruntime as ort
from misaki import zh
root=pathlib.Path(__file__).resolve().parents[1]
d=pathlib.Path(os.environ['MODEL_DIR'])
cast=json.loads((root/'src/cast.json').read_text())
vocab=json.loads((d/'config.json').read_text())['vocab']
opt=ort.SessionOptions()
opt.intra_op_num_threads=3
model=ort.InferenceSession(str(d/'kokoro.onnx'),opt)
g2p=zh.ZHG2P()
def bank(s):
    return [np.fromfile(f,dtype=np.float32).reshape(510,256) for f in sorted(d.glob('z'+s+'_*.bin'))]
m,f=bank('m'),bank('f')
for i,c in enumerate(cast):
    voices=f if i in [0,2,3,4,8,9,11,25,29] else m
    mix=(i//4+1)*.068
    style=voices[i%4]*(1-mix)+voices[(i+1+i//12)%4]*mix
    rate=.93+(i*7%13)*.012
    for j,line in enumerate(c[2:]+['吃！','碰！','槓！']):
        path=root/'public/voices'/f'{i}-{j}.mp3'
        if path.exists() and j!=7 and (i,j) not in [(9,4),(20,3),(28,0)]:continue
        phon=g2p(line.replace("同行","同型").replace("音樂","音月").replace("樂章","月章"))[0]
        if j==7: phon='ka↘ŋ!'
        ids=[vocab[ch] for ch in phon if ch in vocab]
        wav=model.run(None,{'input_ids':np.array([[0,*ids,0]],np.int64),'style':style[len(ids):len(ids)+1],'speed':np.array([rate],np.float32)})[0].flatten()
        wav=wav*.86/max(abs(wav).max(),.01)
        print(i,j,line,phon,len(wav)/24000,flush=True)
        subprocess.run(['ffmpeg','-y','-v','error','-f','f32le','-ar','24000','-ac','1','-i','-','-af',f'asetrate={int(24000*(.945+(i*11%17)*.007))},aresample=24000','-b:a','64k',str(path)],input=wav.tobytes(),check=True)
