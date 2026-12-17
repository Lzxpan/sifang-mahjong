"""Cut leading and trailing silence from each rendered phrase while preserving consonants."""
import numpy as np
import soundfile as sf
import subprocess
from pathlib import Path
for path in (Path(__file__).resolve().parents[1]/'public/voices').glob('*.mp3'):
    wave,rate=sf.read(path)
    assert np.isfinite(wave).all() and max(abs(wave))>.1
    active=np.where(abs(wave)>.009)[0]
    crop=wave[max(0,active[0]-int(.065*rate)):active[-1]+int(.125*rate)]
    subprocess.run(['ffmpeg','-y','-v','error','-f','f32le','-ar',str(rate),'-ac','1','-i','-','-b:a','72k',str(path)],input=crop.astype('float32').tobytes(),check=True)
