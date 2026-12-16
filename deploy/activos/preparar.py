#!/usr/bin/env python3
"""Lee Archive.zip (o una carpeta, .xlsx o .csv) y genera un CSV listo para cargar.sh.
Uso: python3 -I preparar.py ORIGEN SALIDA.csv     Solo lee el origen; no toca la base.
Las fotos que cita la hoja quedan, reducidas, en la carpeta SALIDA-fotos (usa sips, de macOS).
En los formularios de Microsoft Forms el código sale del ID de la respuesta: ADM-0003 es la respuesta 3.
"""
import csv, io, re, subprocess, sys, unicodedata, zipfile
from datetime import date, datetime, timedelta
from pathlib import Path
from urllib.parse import unquote
from xml.etree import ElementTree as ET

# campo de MLM -> encabezados aceptados (sin acentos ni signos, en minúsculas)
CAMPOS = {
    'code': 'codigo|code|cod|no activo|numero de activo|num activo|codigo activo|codigo de activo|codigo del activo|id activo|activo fijo no|no',
    'name': 'nombre del activo|descripcion del activo|activo|articulo|equipo|bien|nombre|name|descripcion',
    'description': 'descripcion|description|detalle|detalles|observacion|observaciones|caracteristica|caracteristicas|comentario|comentarios|nota|notas',
    'category': 'categoria|category|clase|grupo|familia|tipo de activo|clasificacion|rubro',
    'asset_type': 'tipo|subtipo|tipo equipo|tipo de equipo',
    'area': 'ubicacion del activo|ubicacion|area|departamento|oficina|localizacion|location|piso|nivel',
    'manufacturer': 'marca|fabricante|manufacturer|brand',
    'model': 'modelo|model',
    'serial_number': 'serie|serial|numero de serie|no serie|no de serie|num serie|serial number|no serial',
    'asset_tag': 'etiqueta|placa|tag|asset tag|codigo de barra|codigo de barras|chapa',
    'purchase_date': 'fecha de compra|fecha compra|fecha adquisicion|fecha de adquisicion|fecha|purchase date',
    'install_date': 'fecha de instalacion|fecha instalacion|install date',
    'warranty_end_date': 'fecha de garantia|garantia|fin de garantia|vencimiento garantia|garantia hasta',
    'purchase_cost': 'costo|costo de compra|costo adquisicion|costo de adquisicion|valor|valor de compra|valor adquisicion|valor de adquisicion|precio|monto|cost',
    'salvage_value': 'valor residual|valor de rescate|valor salvamento|valor de salvamento',
    'status': 'estado|estatus|status|condicion',
    'image': 'imagen del activo|imagen|foto|fotos|image',
    'form_id': 'id',
}
ALIAS = {c: v.split('|') for c, v in CAMPOS.items()}
NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
REL = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'
MAXIMO = 300 * 1024 * 1024

def llano(v):
    v = unicodedata.normalize('NFD', str(v or '')).encode('ascii', 'ignore').decode().lower()
    return ' '.join(re.sub(r'[^a-z0-9]+', ' ', v).split())

def leer_xlsx(datos):
    z = zipfile.ZipFile(io.BytesIO(datos))
    if sum(i.file_size for i in z.infolist()) > MAXIMO: raise ValueError('libro demasiado grande')
    def xml(n):
        d = z.read(n)
        if b'<!DOCTYPE' in d[:2000] or b'<!ENTITY' in d[:2000]: raise ValueError('XML no permitido')
        return ET.fromstring(d)
    cad = [''.join(t.text or '' for t in s.iter('{%s}t' % NS['m'])) for s in xml('xl/sharedStrings.xml').findall('m:si', NS)] if 'xl/sharedStrings.xml' in z.namelist() else []
    rels = {r.get('Id'): r.get('Target') for r in xml('xl/_rels/workbook.xml.rels')}
    for h in xml('xl/workbook.xml').find('m:sheets', NS):
        ruta = rels[h.get(REL)]; ruta = ruta.lstrip('/') if ruta.startswith('/') else 'xl/' + ruta
        filas = []
        for f in xml(ruta).iter('{%s}row' % NS['m']):
            fila = {}
            for c in f.findall('m:c', NS):
                col = 0
                for l in re.match('[A-Z]+', c.get('r') or 'A').group(): col = col * 26 + ord(l) - 64
                v = c.find('m:v', NS); t = c.get('t')
                fila[col - 1] = (cad[int(v.text)] if t == 's' and v is not None else ''.join(x.text or '' for x in c.iter('{%s}t' % NS['m'])) if t == 'inlineStr'
                                 else '' if t == 'e' or v is None else v.text or '')
            filas.append([fila.get(i, '').strip() for i in range(max(fila, default=-1) + 1)])
        yield h.get('name'), filas

def leer_csv(datos):
    for cod in ('utf-8-sig', 'cp1252'):
        try: t = datos.decode(cod); break
        except UnicodeDecodeError: pass
    sep = max(';,\t', key=t[:4000].count)
    yield 'csv', [[c.strip() for c in f] for f in csv.reader(io.StringIO(t), delimiter=sep)]

FOTOS = {}
norma = lambda n: unicodedata.normalize('NFC', unquote(n)).replace('\\', '/').split('/')[-1].split('?')[0]

def tablas(nombre, datos, nivel=0):
    ext = Path(nombre).suffix.lower()
    if ext in ('.xlsx', '.xlsm'):
        for h, f in leer_xlsx(datos): yield f'{nombre} [{h}]', f
    elif ext in ('.csv', '.txt'):
        for h, f in leer_csv(datos): yield nombre, f
    elif ext == '.zip' and nivel < 2:
        z = zipfile.ZipFile(io.BytesIO(datos))
        if sum(i.file_size for i in z.infolist()) > MAXIMO: raise ValueError('zip demasiado grande')
        for i in z.infolist():
            if not i.is_dir() and '__MACOSX' not in i.filename and not Path(i.filename).name.startswith(('.', '~$')):
                yield from tablas(i.filename, z.read(i), nivel + 1)
    elif ext in ('.jpg', '.jpeg', '.png', '.webp', '.heic'): FOTOS[norma(nombre)] = datos
    else: print(f'  sin leer: {nombre} ({len(datos):,} bytes)')

def mapear(fila):
    libres, m = {i: llano(c) for i, c in enumerate(fila) if llano(c)}, {}
    for pos in range(max(map(len, ALIAS.values()))):            # primero los alias más exactos de cada campo
        for campo, al in ALIAS.items():
            if campo in m or pos >= len(al): continue
            i = next((i for i, c in libres.items() if c == al[pos]), None)
            if i is not None: m[campo] = i; del libres[i]
    return m, [fila[i] for i in libres]

def fecha(v):
    if re.fullmatch(r'\d{5}(\.\d+)?', v): return (date(1899, 12, 30) + timedelta(days=int(float(v)))).isoformat()
    for f in ('%Y-%m-%d', '%d/%m/%Y', '%d-%m-%Y', '%d/%m/%y', '%Y-%m-%d %H:%M:%S'):
        try: return datetime.strptime(v, f).date().isoformat()
        except ValueError: pass
    return ''

def monto(v):
    v = re.sub(r'[^\d,.-]', '', v)
    if re.search(r',\d{1,2}$', v): v = v.replace('.', '').replace(',', '.')
    try: n = round(float(v.replace(',', '')), 2); return f'{n:.2f}' if 0 <= n < 1e12 else ''
    except ValueError: return ''

def estado(v):
    v = llano(v)
    if re.search(r'mantenimiento|reparacion', v): return 'EN_MANTENIMIENTO'
    if re.search(r'fuera|danad|averiad|no funciona|malo', v): return 'FUERA_DE_SERVICIO'
    if re.search(r'retirad|descargad|baja|descartad', v): return 'RETIRADO'
    return 'OPERATIVO'

def main(origen, salida):
    origen = Path(origen); fuentes = [p for p in sorted(origen.rglob('*')) if p.is_file() and not p.name.startswith(('.', '~$'))] if origen.is_dir() else [origen]
    filas, avisos, vistos = [], [], {}
    for p in fuentes:
        for nombre, t in tablas(p.name, p.read_bytes()):
            cab = max(range(min(len(t), 25)), key=lambda i: len(mapear(t[i])[0]), default=None)
            m, sobra = mapear(t[cab]) if cab is not None else ({}, [])
            if len(m) < 2 or not ({'name', 'description'} & set(m)): print(f'  sin encabezados reconocibles: {nombre} ({len(t)} filas)'); continue
            if 'name' not in m: m['name'] = m.pop('description')
            print(f'  {nombre}: encabezado en fila {cab + 1}; ' + ', '.join(f'{t[cab][i]!r}→{c}' for c, i in m.items()) + (f'; sin usar: {sobra}' if sobra else ''))
            for n, f in enumerate(t[cab + 1:], cab + 2):
                r = {c: (' '.join(f[i].split()) if i < len(f) else '') for c, i in m.items()}
                if not r.get('name') or llano(r['name']).startswith('total'): 
                    if any(r.values()): avisos.append(f'{nombre} fila {n}: sin nombre o total, se omite')
                    continue
                for c in ('purchase_date', 'install_date', 'warranty_end_date'):
                    if r.get(c): v = r[c]; r[c] = fecha(v); r[c] or avisos.append(f'{nombre} fila {n}: fecha no entendida {v!r}')
                for c in ('purchase_cost', 'salvage_value'):
                    if r.get(c): v = r[c]; r[c] = monto(v); r[c] or avisos.append(f'{nombre} fila {n}: monto no entendido {v!r}')
                r['status'] = estado(r.get('status', ''))
                if r.get('area'): r['description'] = '. '.join(x for x in (r.get('description'), f"Área: {r['area']}") if x)
                r['code'] = (r.get('code') or '').removesuffix('.0') if hasattr(str, 'removesuffix') else re.sub(r'\.0$', '', r.get('code') or '')
                if not r['code'] and r.get('form_id', '').isdigit(): r['code'] = f"ADM-{int(r['form_id']):04d}"
                if not r['code']: r['code'] = f'ADM-{len(filas) + 1:04d}'; avisos.append(f"{nombre} fila {n}: sin código, se asigna {r['code']}")
                if r['code'] in vistos: avisos.append(f"{nombre} fila {n}: código {r['code']} repetido (ya en {vistos[r['code']]}), se omite"); continue
                vistos[r['code']] = f'{nombre} fila {n}'; r['category'] = r.get('category') or 'Sin categoría'; filas.append(r)
    cols = ['code', 'name', 'description', 'category', 'asset_type', 'manufacturer', 'model', 'serial_number', 'asset_tag',
            'purchase_date', 'install_date', 'warranty_end_date', 'purchase_cost', 'salvage_value', 'status']
    carpeta, usadas = Path(str(salida).removesuffix('.csv') + '-fotos') if hasattr(str, 'removesuffix') else Path(re.sub(r'\.csv$', '', str(salida)) + '-fotos'), set()
    for r in filas:
        n = norma(r.pop('image', '') or ''); r['image_file'] = ''
        if not n: continue
        if n not in FOTOS: avisos.append(f"{r['code']}: no aparece la foto {n!r}"); continue
        carpeta.mkdir(exist_ok=True); destino = carpeta / (re.sub(r'[^A-Za-z0-9-]', '-', r['code']) + '.jpg'); original = destino.with_suffix('.orig')
        original.write_bytes(FOTOS[n])
        subprocess.run(['sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', '75', '-Z', '1600', str(original), '--out', str(destino)], check=True, stdout=subprocess.DEVNULL)
        original.unlink(); r['image_file'] = destino.name; usadas.add(n)
    for n in sorted(set(FOTOS) - usadas): avisos.append(f'foto sin activo: {n}')
    series = {}
    for r in filas:
        if r.get('serial_number'): series.setdefault(r['serial_number'], []).append(r['code'])
        modelo = llano(re.split(r'[ ,/]', r.get('model') or '')[0]).replace(' ', '')
        if len(modelo) > 4 and modelo in llano(r.get('serial_number')).replace(' ', ''): avisos.append(f"{r['code']}: la serie {r['serial_number']!r} parece ser el modelo")
    avisos += [f"serie {s!r} repetida en {', '.join(c)}" for s, c in series.items() if len(c) > 1]
    cols.append('image_file')
    with open(salida, 'w', newline='', encoding='utf-8') as fh:
        w = csv.DictWriter(fh, cols, extrasaction='ignore', lineterminator='\n'); w.writeheader(); w.writerows(filas)
    print(f'\n{len(filas)} activos → {salida}\n{len(avisos)} avisos'); print('\n'.join('  ' + a for a in avisos[:60]))
    total = sum(float(f.get('purchase_cost') or 0) for f in filas); print(f'costo total: {total:,.2f}')

if __name__ == '__main__':
    if len(sys.argv) != 3: sys.exit(__doc__)
    main(*sys.argv[1:])
