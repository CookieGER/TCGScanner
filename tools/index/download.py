import json,re,os,time,threading,urllib.request
from concurrent.futures import ThreadPoolExecutor
d='/tmp/data/'
de=json.load(open(d+'cards_de.json'));en={c['id']:c for c in json.load(open(d+'cards_en.json'))}
sets={s['id']:s for s in json.load(open(d+'sets_de.json'))}
out=[]
for c in de:
    s=c['id'].rsplit('-',1)[0]
    if re.match(r'^(P-[A-Z]|[A-Z]\d+[a-z]?)$',s): continue
    im=c.get('image') or en.get(c['id'],{}).get('image')
    if im and re.fullmatch(r'https://assets\.tcgdex\.net/[\w./%\-]+',im) and re.fullmatch(r'[\w.!?%\-]+',c['id']):
        out.append(dict(id=c['id'],n=c['name'],l=c['localId'],s=s,sn=sets.get(s,{}).get('name',''),o=sets.get(s,{}).get('cardCount',{}).get('official'),im=im,de=bool(c.get('image'))))
json.dump(out,open(d+'manifest.json','w'),ensure_ascii=False)
print(len(out),flush=True)
def g(i):
    p=f'/tmp/img/{i}.webp'
    if os.path.exists(p): return 1
    for k in range(3):
        try:
            b=urllib.request.urlopen(out[i]['im']+'/low.webp',timeout=30).read()
            open(p+'.t','wb').write(b);os.rename(p+'.t',p);return 1
        except urllib.error.HTTPError as e:
            if e.code==404: return 0
            time.sleep(2*(k+1))
        except Exception: time.sleep(2*(k+1))
    return 0
with ThreadPoolExecutor(8) as e: r=list(e.map(g,range(len(out))))
print('ok',sum(r),'fail',len(r)-sum(r))
