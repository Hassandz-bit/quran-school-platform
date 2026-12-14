# Arabic recognition on the web

Files are served by the application when a user reads a field. There is no runtime call to an external OCR service.

- Handwriting uses [ArabicOCR-KHATT](https://huggingface.co/FixFips/arabicocr-khatt/tree/d1e394ced68290bf92e88ba5d34bb02d710f9fc1), MIT, © 2025 Osama Sharaf (LICENSE-KHATT). The upstream [architecture](https://github.com/FixFips/ArabicOCR_KHATT/blob/9514746a054433f1bd4f13298598def9f5d99bac/arabicocr_khatt/model.py) and weights are adapted here. The local conversion folds batch normalization, quantizes the large weight matrices to signed bytes, exports a variable-width ONNX graph and extracts the original vocabulary. To reproduce from the checkout root, use Python 3.12 with CPU torch 2.9.1, numpy and onnx 1.23.2. Run `python vendor/arabic-ocr/export-khatt.py /path/to/crnn_best.pt` with the pinned checkpoint. The script rejects a hash mismatch.
- Printed Arabic uses [PaddleOCR arabic_PP-OCRv5_mobile_rec_onnx](https://huggingface.co/PaddlePaddle/arabic_PP-OCRv5_mobile_rec_onnx/tree/14aaedcd75825982689ecf5cd64ab33ee083215a), Apache 2.0 (LICENSE). The model is unchanged. Its inference.yml character_dict is stored as JSON with CTC blank prepended and space appended.
- ONNX Runtime Web is distributed under the [MIT license](https://github.com/microsoft/onnxruntime/blob/main/LICENSE). Tesseract remains available for numeric fields and Latin script.
- The scores describe model output. They are not calibrated accuracy estimates. Names must be reviewed against the image before registration. No training or evaluation images are included.
