#!/usr/bin/env python3
"""Read and fill IRCC's official (XFA) PDF forms.

IRCC encrypts its forms but allows "fill in form fields". This fills them the way
Adobe Reader does when someone types and saves: the answers go into the form's
<xfa:data> section, appended to the end of the file as an incremental update,
encrypted with the form's own key. The original bytes, IRCC's usage-rights
signature and the form's own Validate button are left untouched.

  python3 xfa.py inspect  < form.pdf             -> JSON about the form
  python3 xfa.py fields < form.pdf                -> JSON: every box, its kind and its list
  python3 xfa.py fill VALUES.json < form.pdf > filled.pdf   (report on stderr as JSON)

VALUES.json: {"Page1/PersonalDetails/Name/FamilyName": "AYDIN",
              "Page1/PersonalDetails/PlaceBirthCountry": {"v": "045", "list": "CountryOfBirthList"}}
A value with "list" is written only if that code is in the form's own list of values.
A value {"pick": ["045", "Türkiye", "Turkey"]} is matched against the box's own options
(code or label) and skipped if none matches. Boxes that exist in the form but not yet in
its data (rows added on demand) are created.
"""
import html
import io
import json
import re
import sys
import zlib
import xml.etree.ElementTree as ET

import pypdf
from pypdf.generic import ArrayObject, DictionaryObject, IndirectObject, NameObject, NumberObject, StreamObject, TextStringObject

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


def _clean(x):
    x = re.sub(r'\sxmlns(:\w+)?="[^"]*"', '', x)
    x = re.sub(r'(\s)[A-Za-z]+:([A-Za-z]+=)', r'\1\2', x)
    return re.sub(r'<(/?)[A-Za-z]+:', r'<\1', x)


def _text(e):
    return ' '.join(' '.join(e.itertext()).split()) if e is not None else ''


def fields_of(template_xml):
    """Map each data path to what the form's template says about that box:
    its kind, the IRCC list it takes values from, or its fixed options."""
    t = ET.fromstring(_clean(template_xml))
    root = t.find('subform')
    out = {}

    def add(path, el, kind):
        info = {'kind': kind}
        bi = el.find('bindItems')
        if bi is not None and bi.get('ref'):
            m = re.search(r'LOV\.(\w+)\.', bi.get('ref'))
            if m:
                info['list'] = m.group(1)
        items = el.findall('items')
        if items:
            shown = [_text(i) for i in items[0]]
            saved = [_text(i) for i in items[-1]]
            info['items'] = list(zip(shown, saved))
        if kind == 'radio':
            opts = []
            for f in el.findall('field'):
                it = f.find('items')
                if it is not None and len(it):
                    opts.append((_text(f.find('caption')) or f.get('name') or '', _text(it[0])))
            info['items'] = opts
        out.setdefault(path, info)

    def walk(el, p):
        for k in el:
            name = k.get('name')
            if k.tag in ('subform', 'subformSet', 'area'):
                walk(k, f'{p}/{name}' if name and k.tag == 'subform' else p)
            elif k.tag in ('field', 'exclGroup') and name:
                b = k.find('bind')
                if b is not None and b.get('match') == 'none':
                    continue
                path = f'{p}/{name}'.lstrip('/')
                if b is not None and b.get('match') == 'dataRef' and (b.get('ref') or '').startswith('$record.'):
                    path = re.sub(r'\[[^\]]*\]', '', b.get('ref')[8:]).replace('.', '/')
                if k.tag == 'exclGroup':
                    add(path, k, 'radio')
                else:
                    ui = k.find('ui')
                    add(path, k, list(ui)[0].tag if ui is not None and len(ui) else 'text')
    walk(root, '')
    return root.get('name') or 'form1', out


def _choices(info, lov):
    """The (shown text, saved code) pairs a box accepts."""
    if info.get('list'):
        block = re.search(rf'<{info["list"]}\s*>(.*?)</{info["list"]}\s*>', lov, re.S)
        if not block:
            return None
        return [(html.unescape(t.strip()), html.unescape(c)) for c, t in re.findall(r'lic="([^"]*)"\s*>([^<]*)<', block.group(1))]
    return info.get('items')


def _norm(s):
    return re.sub(r'\s+', ' ', s or '').strip().lower()


def pick(cands, choices):
    """Choose the option that matches: the code itself, then an exact label
    ("Turkey", "TUR (Turkey)"), then a label with a short code in front
    ("F Female", "TUR Turkey"). Exact matches always win, so "Sudan" never
    lands on "South Sudan"."""
    for c in cands:
        if any(code == c for _, code in choices):
            return c
    norm = [(_norm(shown), code or shown) for shown, code in choices]
    tests = (
        lambda s, n: s == n or s.endswith(f'({n})') and len(s) - len(n) <= 8 or s.startswith(f'{n} ('),
        lambda s, n: re.fullmatch(rf'[a-z0-9]{{1,3}} {re.escape(n)}', s) is not None,
    )
    for test in tests:
        for c in cands:
            n = _norm(c)
            if n:
                for s, code in norm:
                    if test(s, n):
                        return code
    return None


def _read_data(r, parts):
    if 'datasets' not in parts:
        return None, None, None, None
    ref = parts['datasets']
    if not isinstance(ref, IndirectObject):
        ref = ref.indirect_reference
    xml = r.get_object(ref).get_data().decode('utf8')
    return ref, xml, re.search(r'<xfa:data\s*>', xml), re.search(r'</xfa:data\s*>', xml)


def fill(buf, values):
    r, parts = load(buf)
    if 'template' not in parts:
        raise SystemExit(json.dumps({'error': 'This PDF has no IRCC form inside.'}))
    root_name, boxes = fields_of(parts['template'].get_object().get_data().decode('utf8', 'replace'))
    ref, xml, m1, m2 = _read_data(r, parts)
    if xml is not None and m1 and m2:
        data = ET.fromstring(re.sub(r'^<xfa:data\s*>', f'<xfa:data xmlns:xfa="{NS}">', xml[m1.start():m2.end()]))
        lov = xml[:m1.start()] + xml[m2.end():]  # IRCC's lists can sit before or after the data
        form = list(data)[0] if len(data) else ET.SubElement(data, root_name)
    else:
        data = ET.Element(f'{{{NS}}}data')
        form = ET.SubElement(data, root_name)
        lov = xml or ''
    filled, skipped = [], []
    for path, val in values.items():
        if isinstance(val, dict):
            v, lst, cands = val.get('v'), val.get('list'), val.get('pick')
        else:
            v, lst, cands = val, None, None
        info = boxes.get(re.sub(r'\[\d+\]', '', path))
        if cands is not None:
            cands = [c for c in cands if c]
            if not cands:
                continue
            ch = _choices(info, lov) if info else None
            v = pick(cands, ch) if ch else None
            if v is None:
                skipped.append({'path': path, 'why': 'no matching option on the form' if ch else 'not a list on this edition of the form'})
                continue
        if v in (None, ''):
            continue
        el = form.find(path)
        if el is None:
            if info is None:
                skipped.append({'path': path, 'why': 'not on this edition of the form'})
                continue
            el = form
            for step in path.split('/'):
                m = re.fullmatch(r'(\w[\w.-]*)(?:\[(\d+)\])?', step)
                tag, idx = m.group(1), int(m.group(2) or 1)
                found = el.findall(tag)
                while len(found) < idx:
                    found.append(ET.SubElement(el, tag))
                el = found[idx - 1]
        if lst:
            block = re.search(rf'<{lst}\s*>(.*?)</{lst}\s*>', lov, re.S)
            if not block or not re.search(rf'lic="{re.escape(str(v))}"', block.group(1)):
                skipped.append({'path': path, 'why': f'value not in IRCC list {lst}'})
                continue
        for kid in list(el):  # a rich-text placeholder would hide the answer in Adobe Reader
            if kid.tag.split('}')[-1] in ('body', 'html', 'p', 'span'):
                el.remove(kid)
        el.text = str(v)
        filled.append(path)
    new = ET.tostring(data, encoding='unicode').replace(f'<xfa:data xmlns:xfa="{NS}">', '<xfa:data>', 1)
    new = new.replace(f'<xfa:data xmlns:xfa="{NS}" />', '<xfa:data/>')

    objs = []
    if ref is not None and m1 and m2:
        objs.append((ref.idnum, ref.generation, _stream((xml[:m1.start()] + new + xml[m2.end():]).encode('utf8'))))
    else:
        # The form has no data section: add one, as Adobe Reader does when it saves a filled form.
        num = int(r.trailer['/Size'])
        packet = f'<xfa:datasets xmlns:xfa="{NS}">{new}</xfa:datasets>'
        objs.append((num, 0, _stream(packet.encode('utf8'))))
        af_ref = r.trailer['/Root'].raw_get('/AcroForm')
        if not isinstance(af_ref, IndirectObject):
            raise SystemExit(json.dumps({'error': 'This form’s layout isn’t supported for filling yet.'}))
        af = af_ref.get_object()
        arr = af['/XFA']
        names = [str(arr[i]) for i in range(0, len(arr), 2)]
        # Put the data section after the template, before any closing packet.
        at = names.index('template') + 1 if 'template' in names else max(len(names) - 1, 1)
        new_arr = ArrayObject()
        for i in range(len(names)):
            if i == at:
                new_arr += [TextStringObject('datasets'), IndirectObject(num, 0, r)]
            new_arr += [list.__getitem__(arr, 2 * i), list.__getitem__(arr, 2 * i + 1)]
        if at >= len(names):
            new_arr += [TextStringObject('datasets'), IndirectObject(num, 0, r)]
        new_af = DictionaryObject({k: af.raw_get(k) for k in af.keys()})
        new_af[NameObject('/XFA')] = new_arr
        objs.append((af_ref.idnum, af_ref.generation, new_af))
    return _append(buf, r, objs), {'filled': filled, 'skipped': skipped}


def _stream(plain):
    so = StreamObject()
    so._data = zlib.compress(plain, 9)
    so[NameObject('/Filter')] = NameObject('/FlateDecode')
    return so


def _append(buf, r, objs):
    """Append objects as an incremental update with a cross-reference stream.
    Each object is encrypted with the document's own key, so the file stays
    as IRCC made it apart from the answers."""
    body = b''
    offsets = []
    t = r.trailer
    size = int(t['/Size'])
    new_size = max([size] + [n + 1 for n, _, _ in objs])
    for num, gen, obj in objs:
        if r.is_encrypted:
            obj = r._encryption.encrypt_object(obj, num, gen)
        out = io.BytesIO()
        if isinstance(obj, StreamObject):
            data = obj._data
            d = DictionaryObject({k: v for k, v in obj.items() if k not in ('/Length', '/DecodeParms')})
            d[NameObject('/Length')] = NumberObject(len(data))
            d.write_to_stream(out)
            chunk = out.getvalue() + b'\nstream\n' + data + b'\nendstream'
        else:
            obj.write_to_stream(out)
            chunk = out.getvalue()
        offsets.append((num, gen, len(buf) + len(body) + 1))
        body += f'\n{num} {gen} obj\n'.encode() + chunk + b'\nendobj\n'
    xnum = new_size
    off_x = len(buf) + len(body)
    entries = sorted(offsets) + [(xnum, 0, off_x)]
    rows, index = b'', []
    for num, gen, off in entries:
        rows += bytes([1]) + off.to_bytes(4, 'big') + bytes([gen % 256])
        index += [num, 1]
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
    idx = ' '.join(map(str, index))
    xdict = f'<</Type/XRef/Size {xnum + 1}{extra}/Prev {prev}/Index [{idx}]/W [1 4 1]/Filter/FlateDecode/Length {len(rowsz)}>>'
    xref = f'{xnum} 0 obj\n{xdict}\nstream\n'.encode() + rowsz + f'\nendstream\nendobj\nstartxref\n{off_x}\n%%EOF\n'.encode()
    return buf + body + xref


def fields_cmd(buf):
    r, parts = load(buf)
    root, boxes = fields_of(parts['template'].get_object().get_data().decode('utf8', 'replace'))
    return {'root': root, 'boxes': boxes}


if __name__ == '__main__':
    src = sys.stdin.buffer.read()
    try:
        if sys.argv[1] == 'inspect':
            print(json.dumps(inspect(src)))
        elif sys.argv[1] == 'fields':
            print(json.dumps(fields_cmd(src)))
        elif sys.argv[1] == 'fill':
            out, report = fill(src, json.load(open(sys.argv[2], encoding='utf8')))
            sys.stdout.buffer.write(out)
            sys.stderr.write(json.dumps(report))
    except pypdf.errors.PdfReadError as e:
        print(json.dumps({'error': f'Not a readable PDF: {e}'}))
        sys.exit(2)
