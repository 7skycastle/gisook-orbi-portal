"""Build a static catalog and search index from four checked-out repositories.
Usage: python scripts/build_program_catalog.py <parent directory>
The academy-system-crawler checkout may also be under '사이트 크롤링'.
"""
import json, re, shutil, subprocess, sys
from pathlib import Path
from urllib.parse import quote
from bs4 import BeautifulSoup

base = Path(sys.argv[1]).resolve()
site = Path(__file__).resolve().parents[1] / 'site'
repos = ['study-apps-benchmark', 'tonghap-crawling', 'academy-system-crawler', 'Program-Crawling']
exts = {'.html','.htm','.css','.js','.mjs','.json','.png','.jpg','.jpeg','.svg','.webp','.gif','.woff','.woff2','.ttf','.mp3','.mp4','.webm','.csv'}
catalog, docs = [], []
revisions = {}
# This is a generated tree: remove old snapshots so deleted source files do not remain public.
output = site / 'program-documents'
if output.exists():
    if output.is_symlink() or output.resolve().parent != site.resolve():
        raise RuntimeError('Unexpected program output path')
    shutil.rmtree(output)
for repo in repos:
    root = base / repo
    if not root.exists(): root = base / '사이트 크롤링' / repo
    revisions[repo] = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
    history = subprocess.check_output(['git', '-c', 'core.quotepath=false', 'log', '--format=%x1e%ct', '--name-only', '--no-renames'], cwd=root).decode('utf-8')
    modified = {}
    timestamp = 0
    for line in history.split('\n'):
        if line.startswith('\x1e'):
            timestamp = int(line[1:])
        elif line:
            modified.setdefault(line, timestamp)
    names = subprocess.check_output(['git','ls-files','-z'],cwd=root).decode('utf-8').split('\0')
    files = [Path(n) for n in names if n and Path(n).suffix.lower() in exts and (root/n).is_file()]
    if repo == 'Program-Crawling':
        # Boarding materials are in the existing portal; this dashboard tree duplicates other folders.
        files = [p for p in files if not p.parts[0].startswith('17_') and p.parts[0] != '통합_대시보드_1_to_21' and 'fixtures' not in p.parts]
    for rel in files:
        target = site / 'program-documents' / repo / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(root / rel, target)
        if rel.suffix.lower() not in {'.html','.htm'}: continue
        raw = (root / rel).read_text(encoding='utf-8', errors='replace')
        soup = BeautifulSoup(raw, 'html.parser')
        title = soup.title.get_text(' ',strip=True) if soup.title else rel.stem
        title = re.sub(r'\s+', ' ', title).strip()[:180] or rel.stem
        heading = rel.parts[0] if len(rel.parts)>1 else '대표 자료'
        category = re.sub(r'^\d+[_ .-]*','',heading).replace('_',' ')[:80]
        for tag in soup(['script','style','noscript','svg']): tag.decompose()
        visible = re.sub(r'\s+',' ',soup.get_text(' ',strip=True)).strip()
        # Include textual values embedded in client-rendered data for searchable dynamic dashboards.
        strings = re.findall(r'["\']([^"\'\n]{8,220})["\']', raw)
        useful = ' '.join(x for x in strings if len(re.findall(r'[가-힣]',x)) >= 4 and '<' not in x and 'http' not in x)
        text = (visible + ' ' + useful)[:90000]
        url = './program-documents/' + quote(repo + '/' + rel.as_posix(), safe='/')
        item = {'title':title,'category':category,'repo':repo,'path':rel.as_posix(),'url':url,'size':(root/rel).stat().st_size,'updated':modified.get(rel.as_posix(), 0)}
        catalog.append(item)
        chunks = [text[i:i+1800] for i in range(0,len(text),1800)][:50]
        docs.append({'title':title,'category':category+' '+repo,'url':url,'summary':text[:900], 'sections':[[f'자료 발췌 {i+1}','',chunk] for i,chunk in enumerate(chunks)]})
    print(repo, sum(x['repo']==repo for x in catalog), 'HTML files')
(site/'program-catalog.json').write_text(json.dumps(catalog,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
(site/'program-chat-index.json').write_text(json.dumps({'documents':docs},ensure_ascii=False,separators=(',',':')),encoding='utf-8')
(site/'program-source-revisions.json').write_text(json.dumps(revisions,ensure_ascii=False,sort_keys=True),encoding='utf-8')
