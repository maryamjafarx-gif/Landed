#!/usr/bin/env python3
"""Read and fill IRCC's official (XFA) PDF forms.

IRCC encrypts its forms but allows "fill in form fields". This fills them the way
Adobe Reader does when someone types and saves: the answers go into the form's
<xfa:data> section, appended to the end of the file as an incremental update,
encrypted with the form's own key. The original bytes, IRCC's usage-rights
signature and the form's own Validate button are left untouched.

  python3 xfa.py inspect  < form.pdf             -> JSON about the form
  python3 xfa.py fill VALUES.json < form.pdf > filled.pdf   (report on stderr as JSON)

VALUES.json: {"Page1/PersonalDetails/Name/FamilyName": "AYDIN",
              "Page1/PersonalDetails/PlaceBirthCountry": {"v": "045", "list": "CountryOfBirthList"}}
A value with "list" is written only if that code is in the form's own list of values.
"""
import io
import json
import re
import sys
import zlib
import xml.etree.ElementTree as ET

import pypdf
from pypdf.generic import IndirectObject, StreamObject

NS = 'http://www.xfa.org/schema/xfa-data/1.0/'
ET.register_namespace('xfa', NS)


def load(buf):
    r = pypdf.PdfReader(io.BytesIO(buf))
    root = r.trailer['/Root']
    af = root.get('/AcroForm')
    xfa = af.get_object().get('/XFA') if af else None
    parts = {}
    if xfa is not None:
        arr = xfa.get_object()
        if isinstance(arr, list):
            for i in range(0, len(arr), 2):
                parts[str(arr[i])] = arr.raw_get(i + 1) if hasattr(arr, 'raw_get') else arr[i + 1]
    return r, parts


def inspect(buf):
    r, parts = load(buf)
    title = str((r.metadata or {}).get('/Title') or '')
    m = re.search(r'\b(IMM|CIT)\s?(\d{4})', title)
    edition = None
    if 'template' in parts:
        t = parts['template'].get_object().get_data().decode('utf8', 'replace')
        e = re.search(r'(?:IMM|CIT)\s?\d{4}\s?\((\d{2}-\d{4})\)', t)
        edition = e.group(1) if e else None
    perms = r.trailer['/Root'].get('/Perms')
    return {
        'code': f'{m.group(1)} {m.group(2)}' if m else None,
        'title': title.strip(),
        'edition': edition,
        'xfa': bool(parts),
        'hasData': 'datasets' in parts,
        'encrypted': r.is_encrypted,
        'usageRights': bool(perms and '/UR3' in perms.get_object()),
    }


def fill(buf, values):
    r, parts = load(buf)
    if 'datasets' not in parts:
        raise SystemExit(json.dumps({'error': 'This form has no data section Landed can fill yet.'}))
    ref = parts['datasets']
    if not isinstance(ref, IndirectObject):
        ref = ref.indirect_reference
    stream = r.get_object(ref)
    xml = stream.get_data().decode('utf8')
    m1, m2 = re.search(r'<xfa:data\s*>', xml), re.search(r'</xfa:data\s*>', xml)
    data = ET.fromstring(re.sub(r'^<xfa:data\s*>', f'<xfa:data xmlns:xfa="{NS}">', xml[m1.start():m2.end()]))
    lov = xml[:m1.start()]
    form = list(data)[0]
    filled, skipped = [], []
    for path, val in values.items():
        v, lst = (val.get('v'), val.get('list')) if isinstance(val, dict) else (val, None)
        if v in (None, ''):
            continue
        el = form.find(path)
        if el is None:
            skipped.append({'path': path, 'why': 'not on this edition of the form'})
            continue
        if lst:
            block = re.search(rf'<{lst}\s*>(.*?)</{lst}\s*>', lov, re.S)
            if not block or not re.search(rf'lic="{re.escape(v)}"', block.group(1)):
                skipped.append({'path': path, 'why': f'value not in IRCC list {lst}'})
                continue
        el.text = str(v)
        filled.append(path)
    new = ET.tostring(data, encoding='unicode').replace(f'<xfa:data xmlns:xfa="{NS}">', '<xfa:data>', 1)
    plain = zlib.compress((xml[:m1.start()] + new + xml[m2.end():]).encode('utf8'), 9)

    num, gen = ref.idnum, ref.generation
    payload = plain
    if r.is_encrypted:
        so = StreamObject()
        so._data = plain
        payload = r._encryption.encrypt_object(so, num, gen)._data
    body = f'\n{num} {gen} obj\n<</Filter/FlateDecode/Length {len(payload)}>>\nstream\n'.encode() + payload + b'\nendstream\nendobj\n'

    t = r.trailer
    size = int(t['/Size'])
    off_obj = len(buf) + 1
    off_x = len(buf) + len(body)
    rows = bytes([1]) + off_obj.to_bytes(4, 'big') + bytes([gen % 256]) + bytes([1]) + off_x.to_bytes(4, 'big') + bytes([0])
    rowsz = zlib.compress(rows)
    prev = int(re.findall(rb'startxref\s+(\d+)', buf)[-1])
    extra = ''
    root_ref = t.raw_get('/Root')
    extra += f'/Root {root_ref.idnum} {root_ref.generation} R'
    if '/Encrypt' in t:
        e = t.raw_get('/Encrypt')
        extra += f'/Encrypt {e.idnum} {e.generation} R'
    if '/Info' in t:
        i = t.raw_get('/Info')
        extra += f'/Info {i.idnum} {i.generation} R'
    if '/ID' in t:
        extra += '/ID [' + ' '.join(f'<{bytes(x.original_bytes).hex()}>' for x in t['/ID']) + ']'
    xdict = f'<</Type/XRef/Size {size + 1}{extra}/Prev {prev}/Index [{num} 1 {size} 1]/W [1 4 1]/Filter/FlateDecode/Length {len(rowsz)}>>'
    xref = f'{size} 0 obj\n{xdict}\nstream\n'.encode() + rowsz + f'\nendstream\nendobj\nstartxref\n{off_x}\n%%EOF\n'.encode()
    return buf + body + xref, {'filled': filled, 'skipped': skipped}


if __name__ == '__main__':
    src = sys.stdin.buffer.read()
    try:
        if sys.argv[1] == 'inspect':
            print(json.dumps(inspect(src)))
        elif sys.argv[1] == 'fill':
            out, report = fill(src, json.load(open(sys.argv[2], encoding='utf8')))
            sys.stdout.buffer.write(out)
            sys.stderr.write(json.dumps(report))
    except pypdf.errors.PdfReadError as e:
        print(json.dumps({'error': f'Not a readable PDF: {e}'}))
        sys.exit(2)
