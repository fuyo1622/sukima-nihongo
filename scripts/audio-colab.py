# %% [markdown]
# # スキマ日語：產生發音音檔
#
# 1. 上方選單「執行階段 → 變更執行階段類型」選 **T4 GPU**。
# 2. 「執行階段 → 全部執行」。
#
# 完成後瀏覽器會下載 `sukima-clips.zip`。中途斷線的話，再按一次「全部執行」就會接著做。

# %%
# 準備：下載語音引擎 AivisSpeech Engine 1.3.1 和聲音 morioki，用顯示卡啟動
import hashlib, json, os, pathlib, subprocess, time, urllib.request

ENGINE = 'http://127.0.0.1:10101'
ENGINE_URL = 'https://github.com/Aivis-Project/AivisSpeech-Engine/releases/download/1.3.1/AivisSpeech-Engine-Linux-x64-1.3.1.7z.001'
ENGINE_SHA = 'e985b43ee220e53c89f544e61eda0c88e92cf807657544548a92a89fd87d6b91'
VOICE_URL = 'https://api.aivis-project.com/v1/aivm-models/baaae3c0-7b22-4605-8ba5-80c959b41a48/download?model_type=AIVMX'
VOICE_SHA = '352858a737b23fe0bd0b7bd73a4956be262aad9bb24a7bf0d1eae9a71a466469'
HOME = pathlib.Path('/content/sukima')
HOME.mkdir(exist_ok=True)


def run(command):
    done = subprocess.run(command, shell=True, capture_output=True, text=True)
    if done.returncode:
        raise SystemExit(f'失敗：{command}\n{done.stdout[-1500:]}\n{done.stderr[-1500:]}')
    return done.stdout


def download(url, file, sha):
    if not file.exists():
        run(f'curl -sL --fail --retry 3 -o "{file}.part" "{url}" && mv "{file}.part" "{file}"')
    if hashlib.sha256(file.read_bytes()).hexdigest() != sha:
        file.unlink()
        raise SystemExit(f'{file.name} 下載不完整，請再執行一次')


def engine_up():
    try:
        return urllib.request.urlopen(f'{ENGINE}/version', timeout=3).read().decode()
    except OSError:
        return None


if subprocess.run('nvidia-smi', shell=True, capture_output=True).returncode:
    raise SystemExit('沒有顯示卡：請到「執行階段 → 變更執行階段類型」選 T4 GPU，再執行一次')

if not engine_up():
    print('下載引擎…')
    download(ENGINE_URL, HOME / 'engine.7z', ENGINE_SHA)
    if not (HOME / 'Linux-x64/run').exists():
        run('which 7z || apt-get install -y -q p7zip-full')
        run(f'7z x -y -o{HOME} {HOME}/engine.7z')
    # The engine needs CUDA 12 and cuDNN 9; its own copies work whatever Colab has installed.
    if not (HOME / 'cuda').exists():
        run(f'pip install -q --no-deps --target {HOME}/cuda "nvidia-cudnn-cu12>=9,<10" nvidia-cublas-cu12 nvidia-cuda-runtime-cu12 nvidia-cufft-cu12')
    libs = ':'.join(str(p) for p in (HOME / 'cuda/nvidia').glob('*/lib'))
    env = {**os.environ, 'LD_LIBRARY_PATH': f'{libs}:/usr/lib64-nvidia:{os.environ.get("LD_LIBRARY_PATH", "")}'}
    run(f'chmod +x {HOME}/Linux-x64/run')
    log = open(HOME / 'engine.log', 'w')
    print('啟動引擎（第一次會再下載語言模型，約 2 分鐘）…')
    engine = subprocess.Popen(
        [str(HOME / 'Linux-x64/run'), '--host', '127.0.0.1', '--port', '10101', '--use_gpu', '--output_log_utf8'],
        env=env, stdout=log, stderr=log, cwd=HOME / 'Linux-x64',
    )
    for _ in range(240):
        if engine_up() or engine.poll() is not None:
            break
        time.sleep(3)
    if not engine_up():
        raise SystemExit('引擎沒有啟動：\n' + (HOME / 'engine.log').read_text()[-3000:])

speakers = json.load(urllib.request.urlopen(f'{ENGINE}/speakers'))
if not any(s['name'] == 'morioki' for s in speakers):
    print('下載聲音…')
    download(VOICE_URL, HOME / 'morioki.aivmx', VOICE_SHA)
    run(f'curl -s --fail -F "file=@{HOME}/morioki.aivmx" {ENGINE}/aivm_models/install')
    speakers = json.load(urllib.request.urlopen(f'{ENGINE}/speakers'))
SPEAKER = next(s for s in speakers if s['name'] == 'morioki')['styles'][0]['id']
print('引擎', engine_up(), '準備好了')

# %%
# 產生音檔：會顯示進度和剩餘時間
import base64, lzma, sys
from concurrent.futures import ThreadPoolExecutor

JOBS = '@@JOBS@@'
jobs = [json.loads(line) for line in lzma.decompress(base64.b85decode(JOBS)).decode().splitlines()]
CLIPS = HOME / 'clips'
CLIPS.mkdir(exist_ok=True)


def make(job):
    file = CLIPS / f"{job['key']}.ogg"
    if file.exists():
        return True
    request = urllib.request.Request(
        f'{ENGINE}/synthesis?speaker={SPEAKER}', json.dumps(job['query']).encode(), {'Content-Type': 'application/json'},
    )
    for attempt in range(3):
        try:
            wav = urllib.request.urlopen(request, timeout=180).read()
            part = file.with_suffix('.part')
            subprocess.run(
                ['ffmpeg', '-y', '-loglevel', 'error', '-i', 'pipe:0', '-c:a', 'libopus', '-b:a', '64k', '-f', 'ogg', str(part)],
                input=wav, check=True,
            )
            part.rename(file)
            return True
        except (OSError, subprocess.CalledProcessError) as error:
            problem = error
            time.sleep(2)
    print(job['query']['kana'], problem)
    return False


# The first clips load the voice; after that a clip should take well under a second on the graphics card.
for job in jobs[:3]:
    make(job)
fresh = [j for j in jobs if not (CLIPS / f"{j['key']}.ogg").exists()]
print(f'共 {len(jobs)} 段，還要做 {len(fresh)} 段')
if fresh:
    start = time.time()
    trial = fresh[:12]
    for job in trial:
        make(job)
    each = (time.time() - start) / len(trial)
    print(f'每段 {each:.2f} 秒')
    if each > 2.5 and len(fresh) > 200:
        print((HOME / 'engine.log').read_text()[-2500:])
        raise SystemExit('太慢了：引擎沒有用到顯示卡')

start, done, failed = time.time(), 0, 0
fresh = fresh[12:]
with ThreadPoolExecutor(3) as pool:
    for ok in pool.map(make, fresh):
        done += 1
        failed += not ok
        if done % 200 == 0 or done == len(fresh):
            left = (time.time() - start) / done * (len(fresh) - done)
            print(f'{done} / {len(fresh)}，大約再 {left / 60:.0f} 分鐘', flush=True)
print('完成' if not failed else f'有 {failed} 段失敗，再執行一次這一格就會補做')

# %%
# 打包並下載
import zipfile

ZIP = pathlib.Path('/content/sukima-clips.zip')
with zipfile.ZipFile(ZIP, 'w', zipfile.ZIP_STORED) as z:
    for file in sorted(CLIPS.glob('*.ogg')):
        z.write(file, file.name)
print(len(list(CLIPS.glob('*.ogg'))), '段', round(ZIP.stat().st_size / 1e6), 'MB')
try:
    from google.colab import files
    files.download(str(ZIP))
except ImportError:
    pass
