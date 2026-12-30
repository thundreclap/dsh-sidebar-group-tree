# Third-party notices

This repository vendors source files from the following MIT-licensed packages of the DeepSeek Harness
distribution (`@deepseek-ai/dsh-client-ui-workspace` and helper util packages). Their original licence texts are
kept next to the vendored files under `src/vendor/`.

| Package | Version | Copyright | Licence | Where |
|---|---|---|---|---|
| `@deepseek-ai/dsh-client-ui-workspace` | 0.4.0-rc.2 | DeepSeek | MIT | `src/vendor/ui-workspace/` (`LICENSE`) |
| `@deepseek-ai/dsh-util-workspace-path` | 0.4.0-rc.2 | DeepSeek | MIT | `src/vendor/dsh-util-workspace-path/` (`LICENSE-dsh-util-workspace-path`) |
| `@deepseek-ai/dsh-util-text-search` | 0.4.0-rc.2 | DeepSeek | MIT | `src/vendor/dsh-util-text-search/` (`LICENSE-dsh-util-text-search`) |
| `@deepseek-ai/dsh-util-values` | 0.4.0-rc.2 | DeepSeek | MIT | `src/vendor/dsh-util-values/` (`LICENSE-dsh-util-values`) |
| `@deepseek-ai/dsh-api-workspace-controller` (`default-workspace` subpath) | 0.4.0-rc.2 | DeepSeek | MIT | `src/vendor/dsh-api-workspace-controller/` (`LICENSE-dsh-api-workspace-controller`) |

The vendored files were copied from the running DeepSeek Harness installation and minimally edited for this
plugin (relay child-slot names and the custom group partition in `WorkspaceBrowser.tsx`). The MIT licence text
below applies to those files.

```
MIT License

Copyright (c) 2026 DeepSeek

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

Build-time npm dependencies bundled into `lib/client.js`: `clsx` (MIT) and `fuzzysort` (MIT, consumed by the
vendored `dsh-util-text-search`); `esbuild` is a development-only tool and is not shipped in the bundle.
