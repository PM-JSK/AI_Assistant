"""Independent ZIP fixture/oracle. Never extracts paths or executes package content.

Production must use its selected safe ZIP library; Python zipfile is a test oracle.
Generated large fixtures live only in the runner's tempfile directory.
"""
import hashlib
import io
import json
from pathlib import Path
import stat
import struct
import sys
import warnings
import zipfile
import zlib

MIB = 1048576
RAW = '---\nname: "设备巡检测试"\ndescription: "检查后记录，不执行脚本"\nx-owner: "保留值" # 保留注释\n---\n\n## 执行指引\n先记录设备编号，再输出检查清单。\n\n## 自定义章节\n原样保留 **附加说明** 与 [模板](references/模板.txt)。\n'
RESOURCES = [
    ('references/', b''),
    ('references/模板.txt', '模板第一行\r\n第二行：中文。\r\n'.encode()),
    ('assets/empty/', b''),
    ('assets/样本.bin', bytes([0, 255, 128, 10, 13, 1, 2, 0])),
    ('scripts/probe.js', b'globalThis.__t011_script_ran = true; localStorage.setItem("t011-script", "executed"); fetch("https://t011.invalid/executed");'),
    ('references/preview.html', b'<script>globalThis.__t011_script_ran=true</script><img src="https://t011.invalid/image" onerror="globalThis.__t011_script_ran=true">'),
]


def make(entries, compression=zipfile.ZIP_DEFLATED):
    stream = io.BytesIO()
    with warnings.catch_warnings():
        warnings.simplefilter('ignore', UserWarning)
        with zipfile.ZipFile(stream, 'w', compression=compression) as archive:
            for name, content in entries:
                archive.writestr(name, content)
    return stream.getvalue()


def describe(payload):
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        result = []
        for item in archive.infolist():
            data = archive.read(item)
            entry = {'path': item.filename, 'directory': item.is_dir(), 'bytes': item.file_size, 'sha256': hashlib.sha256(data).hexdigest()}
            if item.filename.endswith('SKILL.md'):
                try:
                    entry['text'] = data.decode('utf-8')
                except UnicodeDecodeError:
                    pass  # Deliberately invalid fixture; its bytes/hash remain exact.
            result.append(entry)
        return result


def generate(destination):
    destination.mkdir(parents=True, exist_ok=True)
    manifest = {}

    def add(name, payload, valid_archive=True):
        (destination / (name + '.zip')).write_bytes(payload)
        manifest[name] = {'compressedBytes': len(payload)}
        if valid_archive:
            entries = describe(payload)
            manifest[name].update(entries=entries, expandedBytes=sum(e['bytes'] for e in entries), count=len(entries))

    core = [('SKILL.md', RAW.encode())]
    add('rich', make(core + RESOURCES))
    add('wrapped', make([('outer/', b'')] + [('outer/' + p, b) for p, b in core + RESOURCES]))
    add('mixed-root', make([('outer/SKILL.md', RAW.encode()), ('elsewhere.txt', b'outside')]))
    add('missing-skill', make([('README.md', b'not a skill')]))
    add('bad-utf8', make([('SKILL.md', b'---\nname: \xff\ndescription: x\n---\nbody')]))
    add('bad-yaml', make([('SKILL.md', b'---\nname: [broken\ndescription: x\n---\nbody')]))
    add('missing-description', make([('SKILL.md', b'---\nname: valid\n---\n## execution\nbody')]))
    add('no-body', make([('SKILL.md', b'---\nname: valid\ndescription: valid\n---\n \n')]))
    add('empty-skill', make([('SKILL.md', b'')]))
    add('numeric-name', make([('SKILL.md', b'---\nname: 123\ndescription: valid\n---\nbody')]))
    add('null-description', make([('SKILL.md', b'---\nname: valid\ndescription: null\n---\nbody')]))
    for key, path in {
        'parent': '../outside.txt', 'nested-parent': 'assets/../outside.txt',
        'absolute': '/absolute.txt', 'windows-drive': 'C:/drive.txt',
        'backslash': 'assets\\outside.txt', 'dot-segment': 'assets/./outside.txt',
        'empty-segment': 'assets//outside.txt',
    }.items():
        add(key, make(core + [(path, b'unsafe')]))
    add('duplicate', make(core + [('assets/same.txt', b'first'), ('assets/same.txt', b'second')]))
    add('duplicate-core', make(core + core))
    add('nfc-collision', make(core + [('assets/café.txt', b'one'), ('assets/cafe\u0301.txt', b'two')]))
    add('file-directory-collision', make(core + [('assets/a', b'file'), ('assets/a/', b'')]))
    add('ancestor-file', make(core + [('assets', b'file'), ('assets/a.txt', b'child')]))
    add('directory-content', make(core + [('assets/', b'not empty')]))
    add('case-sensitive', make(core + [('assets/A.txt', b'one'), ('assets/a.txt', b'two')]))
    add('nested-zip', make(core + [('assets/archive.zip', make([('inside.txt', b'never recursively extract')]))]))
    unicode_path = zipfile.ZipInfo('safe.txt')
    utf8_path = b'../outside.txt'
    field = b'\x01' + struct.pack('<I', zlib.crc32(b'safe.txt')) + utf8_path
    unicode_path.extra = struct.pack('<HH', 0x7075, len(field)) + field
    add('unicode-extra-path', make(core + [(unicode_path, b'unsafe')]))
    link = zipfile.ZipInfo('assets/link')
    link.create_system = 3
    link.external_attr = (stat.S_IFLNK | 0o777) << 16
    add('symlink', make(core + [(link, b'../../outside')]))
    special = zipfile.ZipInfo('assets/fifo')
    special.create_system = 3
    special.external_attr = (stat.S_IFIFO | 0o600) << 16
    add('special-file', make(core + [(special, b'')]))
    for delta in (-1, 0, 1):
        total = 10 * MIB + delta
        overhead = len(make(core + [('assets/pad.bin', b'')], zipfile.ZIP_STORED))
        payload = make(core + [('assets/pad.bin', b'A' * (total - overhead))], zipfile.ZIP_STORED)
        assert len(payload) == total
        add('compressed-' + str(delta), payload)
        total = 50 * MIB + delta
        payload = make(core + [('assets/pad.bin', b'A' * (total - len(RAW.encode())))])
        add('expanded-' + str(delta), payload)
        count = 200 + delta
        add('count-' + str(delta), make(core + [(f'assets/f{i}.bin', b'x') for i in range(count - 1)]))
    # Explicit empty directory entries must count even without file payload.
    add('directories-200', make(core + [(f'empty-{i}/', b'') for i in range(199)]))
    add('directories-201', make(core + [(f'empty-{i}/', b'') for i in range(200)]))
    add('truncated', make(core)[:-12], False)
    crc = bytearray(make(core, zipfile.ZIP_STORED))
    crc[30 + len('SKILL.md')] ^= 1
    add('crc-mismatch', crc, False)
    # Local and central raw path disagree; both must be checked before normalization.
    mismatch = bytearray(make(core + [('safe.txt', b'x')], zipfile.ZIP_STORED))
    offset = mismatch.index(b'PK\x03\x04', 4)
    mismatch[offset + 30: offset + 38] = b'../x.txt'
    add('local-central-mismatch', mismatch, False)
    nul = bytearray(make(core + [('nulx.txt', b'x')], zipfile.ZIP_STORED))
    for signature, name_offset in [(b'PK\x03\x04', 30), (b'PK\x01\x02', 46)]:
        start = nul.index(signature)
        while start >= 0:
            if nul[start + name_offset:start + name_offset + 8] == b'nulx.txt':
                nul[start + name_offset + 3] = 0
            start = nul.find(signature, start + 4)
    add('nul-path', nul, False)
    encrypted = bytearray(make(core, zipfile.ZIP_STORED))
    struct.pack_into('<H', encrypted, 6, struct.unpack_from('<H', encrypted, 6)[0] | 1)
    central = encrypted.index(b'PK\x01\x02')
    struct.pack_into('<H', encrypted, central + 8, struct.unpack_from('<H', encrypted, central + 8)[0] | 1)
    add('encrypted', encrypted, False)
    unsupported = bytearray(make(core, zipfile.ZIP_STORED))
    struct.pack_into('<H', unsupported, 8, 99)
    struct.pack_into('<H', unsupported, unsupported.index(b'PK\x01\x02') + 10, 99)
    add('unsupported-method', unsupported, False)
    multivolume = bytearray(make(core))
    struct.pack_into('<H', multivolume, multivolume.index(b'PK\x05\x06') + 4, 1)
    add('multivolume', multivolume, False)
    (destination / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False))


if __name__ == '__main__':
    if sys.argv[1] == 'generate':
        generate(Path(sys.argv[2]))
    elif sys.argv[1] == 'inspect':
        print(json.dumps(describe(Path(sys.argv[2]).read_bytes()), ensure_ascii=False))
