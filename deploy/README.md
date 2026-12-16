# MLM en servidor propio (sin Supabase)

Cuatro contenedores en el proyecto Docker `mlm`; solo `web` abre un puerto, y solo en 127.0.0.1.

| Contenedor | Qué hace |
| --- | --- |
| `db` | PostgreSQL 17 con `pg_cron`. Crea el esquema desde `sql/modules`, sin modificarlos, más `deploy/db/sql`. |
| `rest` | PostgREST: la API de datos, con los permisos (RLS) de la base. |
| `api` | Login, archivos, tiempo real y push. Reemplaza Auth, Storage, Realtime y la Edge Function. |
| `web` | nginx con el frontend React; reparte `/rest`, `/auth`, `/storage` y `/realtime` en el mismo dominio. |

El frontend conserva la librería `supabase-js` solo como cliente: todo va al mismo dominio, nada a Supabase.

## Operación

- Instalar o actualizar: `deploy/instalar.sh` (desde la Mac; usa el host SSH `appserver`).
- Primer administrador, en el servidor: `cd ~/mlm/deploy && ./crear-admin.sh correo nombre apellido` (pide la clave). También sirve para recuperarla.
- Respaldo: `./respaldar.sh` (base y archivos; conserva 14 días). Conviene un cron diario y copiarlo fuera del servidor.
- Restaurar: `./restaurar.sh mlm-FECHA.dump [archivos-FECHA.tgz]` (pide confirmación y respalda antes).
- Activos: en la Mac, `python3 -I activos/preparar.py Archive.zip activos.csv`; revisar los avisos, copiar `activos.csv` y `activos-fotos/` al servidor y ejecutar `activos/cargar.sh activos.csv`.
- Cambios de esquema: los SQL solo corren con la base vacía. Los parches posteriores se aplican a mano:
  `docker compose exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d mlm < parche.sql`. Lo nuevo nace sin permisos: cada parche debe traer sus `grant`. Si recrea vistas o funciones, repasar `db/sql/95_accesos.sql`.
- `deploy/.env` guarda las claves. No va al repo; respaldarlo aparte. Las claves de la base se fijan al crearla: cambiarlas en `.env` no basta.

## Publicar en mlm.cilm.do

1. En Cloudflare Zero Trust → Networks → Tunnels: crear el túnel `mlm` y copiar su token.
2. En el servidor, agregar `TUNNEL_TOKEN=...` a `~/mlm/deploy/.env` y ejecutar `docker compose --profile tunel up -d`.
3. Comprobar que el túnel aparece conectado y solo entonces agregarle el hostname `mlm.cilm.do` → `http://web:80`.
   Antes hay que quitar el registro DNS actual, que apunta a Hostinger; anotar su valor permite volver atrás.

## Diferencias de seguridad con la versión en Supabase

`db/sql/95_accesos.sql` cierra huecos del esquema original: registro público, cambiar el correo de acceso de otro usuario,
publicar o cancelar documentos de inventario sin permiso, y vistas que mostraban todos los tickets y activos.
Las fotos y los manuales siguen siendo públicos para quien tenga el enlace exacto, como antes.

## Pruebas

`pruebas/probar.mjs` recorre login, permisos, tickets, tiempo real, chat, archivos, activos e inventario.
Crea datos: usarlo solo en una copia (`docker compose -p mlm-prueba up -d`), nunca en producción.
