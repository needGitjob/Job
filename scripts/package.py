"""Build a store-friendly ZIP from an explicit runtime allowlist, without dependencies."""
import json
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
root = Path(__file__).resolve().parent.parent
manifest = json.loads((root / 'manifest.json').read_text())
files = ['manifest.json', 'core.js', 'background.js', 'chatgpt.js', 'douyin.js',
         'popup.html', 'popup.css', 'popup.js', 'PRIVACY.md', *manifest['icons'].values()]
output = root / 'dist' / f"ai-break-{manifest['version_name']}.zip"
output.parent.mkdir(exist_ok=True)
with ZipFile(output, 'w', ZIP_DEFLATED) as archive:
    for name in files:
        archive.write(root / name, name)
print(output)
