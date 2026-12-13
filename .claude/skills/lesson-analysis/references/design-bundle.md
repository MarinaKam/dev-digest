# Reading a bundled design prototype

A standalone design export is one HTML file. The screens are JSX sources stored
base64 (+ gzip when `compressed: true`) inside a
`<script type="__bundler/manifest">` JSON block, so a plain grep finds almost
nothing. Decode in memory; write nothing.

```bash
python3 -I - "<path to design.html>" "<regex, e.g. blast|prior prs>" <<'EOF'
import re, json, base64, gzip, sys
path, pat = sys.argv[1], sys.argv[2]
s = open(path, encoding='utf-8').read()
man = json.loads(re.search(r'<script type="__bundler/manifest"[^>]*>(.*?)</script>', s, re.S).group(1))
for k, v in man.items():
    if not isinstance(v, dict) or not v.get('data'):
        continue
    b = base64.b64decode(v['data'])
    if v.get('compressed'):
        b = gzip.decompress(b)
    t = b.decode('utf-8', 'ignore')
    n = len(re.findall('(?i)' + pat, t))
    if n:
        print(n, k, len(t), t[:80].replace('\n', ' '))
EOF
```

Then print the matching entry in full (component source) and search all entries
for the mock data globals (`NAME =`) the component reads. Mock data across
screens is not internally consistent: it shows shape and look, not behaviour
rules.
