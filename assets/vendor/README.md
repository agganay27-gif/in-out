# Bundled HEIC/HEIF decoders

- `heic2any.min.js` is the browser build of heic2any 0.0.4, distributed under the MIT license according to its upstream package metadata. Source: https://github.com/alexcorvi/heic2any
- `libheif-bundle.js` is the browser WASM build of libheif-js 1.23.5, distributed under LGPL-3.0. Its license is included in `LGPL-3.0.txt`; source: https://github.com/catdad-experiments/libheif-js

The app lazy-loads these local bundles only for HEIC/HEIF/HIF imports. It tries the older worker converter, then the current libheif decoder, then the browser's native decoder. Conversion runs locally; uploaded image data is not sent to a server.
