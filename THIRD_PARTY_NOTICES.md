# Third-party notices

## BlueArchive-Cursors — Millennium Edition

- Source: https://github.com/makipom/BlueArchive-Cursors
- Release used: `millennium-1.3` (`Millennium Edition/millennium_base.cur`)
- License: MIT (repository license metadata). See the upstream repository for the copyright notice.
- Included file: `millennium_base.cur`, used only while `computer_start` is active.

## DSH plugin SDK packages

- `@deepseek-ai/schemastery`, `@deepseek-ai/dsh-session`, `@deepseek-ai/dsh-session-persistence`, `@deepseek-ai/dsh-tools`, and the DSH client UI packages are MIT-licensed DeepSeek Harness packages used as peer dependencies.

## mail-cli

- Source: https://github.com/uGmTEAM/mail-cli
- The upstream repository has no detected SPDX license file. `bin/mail.exe` was built locally from that source for this working copy.
- **Not included in the public release archive unless the upstream author grants redistribution permission.** Users who need mail tools can build the binary locally:
  - Go 1.22+; `CGO_ENABLED=0 go build -o bin/mail.exe .`
  - The rest of the plugin works without `bin/mail.exe`; `mail_*` tools report a missing-binary error.

## OpenCV / opencv-python-headless

- Source: https://github.com/opencv/opencv and https://github.com/opencv/opencv-python
- License: Apache License 2.0 for OpenCV; the Python package metadata is MIT/Apache-2.0.
- Release asset: `opencv_python_headless-5.1.0.95-cp37-abi3-win_amd64.whl` (installer for the DSH Python runtime; not part of the plugin archive).

## Tesseract OCR

- Source: https://github.com/tesseract-ocr/tesseract and https://github.com/UB-Mannheim/tesseract
- License: Apache License 2.0 (Tesseract) and Leptonica BSD-2-Clause.
- Release asset: `tesseract-ocr-w64-setup-5.4.0.20240606.exe` (installer; not part of the plugin archive).

## Former animation dependency

`ba-click-fx` was evaluated during development and has been removed. No `ba-click-fx` code or assets are part of this release.

## @re3lab/bili-api

- Source: https://www.npmjs.com/package/@re3lab/bili-api / https://github.com/renmu123/biliAPI
- Version: 2.13.2
- License: GPL
- Used at runtime for Bilibili video upload (bili_upload). It is a normal npm dependency, not vendored into the plugin source archive; install it with the plugin's dependencies. Review GPL obligations before redistributing the combined work.
