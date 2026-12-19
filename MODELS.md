# 本机识别能力与依赖

## 文字识别

- 提供方为 Microsoft。程序使用 Windows.Media.Ocr.OcrEngine，由 ocr.ps1 调用 TryCreateFromUserProfileLanguages 和 RecognizeAsync。实测 Windows 10.0.26300.0，Windows PowerShell 5.1，运行时返回识别语言 zh-Hans-CN。操作系统内部模型的独立版本号、权重和校验值未由该接口提供。
- [Microsoft OCR API 说明](https://learn.microsoft.com/uwp/api/windows.media.ocr.ocrengine) · [Windows 语言功能包说明](https://learn.microsoft.com/windows-hardware/manufacture/desktop/features-on-demand-language-fod) 。识别器由 Windows 可选语言功能管理，通常通过「设置 → 时间和语言 → 语言和区域 → 中文语言选项」检查 OCR 能力。具体功能包为 Language.OCR，安装位置由系统维护。使用适用的 Windows 许可，项目不分发系统组件或权重，不需要复制模型文件。
- 可在 Windows PowerShell 5.1 核对当前识别语言。

```powershell
[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]::TryCreateFromUserProfileLanguages().RecognizerLanguage.LanguageTag
```

没有可用识别器、语言包不匹配、脚本受限或超时时，请核对系统语言及本机脚本权限。OCR 调用失败时页面提示待复核，不将失败归为无标识。识别器能运行但语言不匹配时也可能漏读。仍可查看画面、解析元数据和登记来源。缺少 OCR 时服务仍可启动。

## 图像与规则

Python 3.12，依赖 [Pillow 13.0.0](https://pypi.org/project/pillow/13.0.0/) 用于解码和分区，[源码与许可](https://github.com/python-pillow/Pillow/tree/13.0.0)。本次安装包元数据标记为 MIT-CMU，可在 Python 运行环境中用 importlib.metadata.metadata('Pillow') 核对。依赖装入项目 .venv 的 Lib/site-packages，安装命令见 README。SQLite、摘要、JSON、CSV 和服务使用 Python 标准库。

标识语义、位置、字高、PNG 结构与七字段核对由 app.py 规则执行。按本题题面及 FDE 记录设置人工复核提示。无其他识别模型、无在线 API、无需密钥，未使用 DeepSeek。图片与识别文本不会传给外部识别服务。
