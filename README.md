# Maqueta tu libro

Convierte un manuscrito de Word en el interior de un libro, en PDF para imprenta. Usa la tipografía y las medidas de impresión de [Kafka DS](https://kafka-ds.jonathanlerma.com).

> Publicado en [maqueta-tu-libro.jonathanlerma.com](https://maqueta-tu-libro.jonathanlerma.com). Falta la prueba con una imprenta.

## Qué hace

- **Lee el Word:** capítulos (estilo Título 1), notas al pie, cursivas, negritas, versos, citas y saltos de escena.
- **Compone el libro:** portadilla, créditos, capítulos en página impar, cabezas, folios, capitular y notas al pie en su página.
- **Entrega un PDF para imprenta:** sangrado de 3 mm, una sola tinta negra, fuentes incluidas y declaración PDF/X-4.
- **Tres tamaños:** 14,8 × 21, 14 × 21 y 17 × 24 cm.

## Qué no hace

- La cubierta.
- Imágenes: el libro solo lleva texto. Si el Word las tiene, se quitan en el navegador, antes de enviarlo.
- Diseño página a página.

## Privacidad

Este programa no guarda, no analiza y no comparte tu manuscrito:

- Cada libro se compone en un proceso propio, que se destruye al terminar.
- No hay base de datos, cuentas, cookies ni registro de visitas.
- Las imágenes del Word nunca salen del navegador.
- Los mensajes de error nunca citan el manuscrito.
- El navegador tiene prohibido enviar datos a otro sitio que no sea este servidor.
- Una prueba vigila, desde el sistema operativo, que nada del libro se escriba en el disco.

Quien lo publique en internet debe revisar también qué registra su proveedor: muchos anotan la dirección IP y la hora de cada visita.

## Probarlo

Necesita Python 3.12 o superior, [pandoc](https://pandoc.org) y las [bibliotecas de WeasyPrint](https://doc.courtbouillon.org/weasyprint/stable/first_steps.html).

```sh
pip install -e ".[dev]"
pytest
```

```python
from pathlib import Path
from maqueta_tu_libro.book import Settings, compose
from maqueta_tu_libro.reader import read

libro = compose(read(Path("manuscrito.docx").read_bytes()), Settings(size="a5"))
Path("libro.pdf").write_bytes(libro.pdf)
```

## Pantallas

Están en `web/`, hechas con React y los componentes de Kafka DS. Necesitan Node 22 y pnpm.

```sh
cd web
pnpm install
pnpm test
pnpm build          # las deja dentro del servidor
pnpm test:browser   # el recorrido completo, en un navegador
```

Para trabajar en ellas, deja el servidor encendido (`python -m maqueta_tu_libro.server`) y usa `pnpm dev`.

## Servidor

```sh
docker build -t maqueta-tu-libro .
docker run --read-only --tmpfs /tmp -p 8080:8080 maqueta-tu-libro
```

`POST /api/book` recibe `{"docx": "<base64>", "settings": {"size", "title", "author", "credits", "notChapters"}}` y responde con el PDF, las páginas, los capítulos y los avisos.

## Licencias

Código MIT. Literata e Inter, SIL OFL 1.1. Perfil de color FOGRA39L, zlib. Kafka DS e iconos Phosphor, MIT. PDF.js, Apache 2.0. fflate, MIT.

Diseñado y construido por [Jonathan Lerma](https://ux.jonathanlerma.com).
