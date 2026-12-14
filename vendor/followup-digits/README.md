# Printed sheet V2 mark reader

This small convolutional network classifies one isolated pen mark on a web follow-up sheet. It distinguishes 0–9, a cross and a horizontal dash. Only 1–5, an allowed cross and a clear dash may become suggestions. The browser rejects multiple sizeable components, heavy borders, blanks and scores below the threshold. The reviewer must check the sheet. Write the digits as 1, 2, 3, 4, 5. Eastern Arabic-Indic shapes were not trained.

Training uses the [MNIST handwritten digit dataset](https://www.tensorflow.org/api_docs/python/tf/keras/datasets/mnist/load_data) collected by Yann LeCun, Corinna Cortes and Christopher J. C. Burges (training split), rendered DejaVu glyphs and synthetic crosses and dashes. No student data or dataset images are shipped. Model weights and code are included locally.

To rebuild, use Python 3.12, NumPy, Pillow, CPU PyTorch 2.9.1, and the Debian DejaVu TrueType fonts. Download [mnist.npz](https://storage.googleapis.com/tensorflow/tf-keras-datasets/mnist.npz) outside the repository, then run `python vendor/followup-digits/train.py /path/to/mnist.npz`. The script checks its SHA-256 before loading and writes `digits.json`. Floating-point results can vary across machines.

Evaluation of the shipped JavaScript reader on 5,051 isolated test images of digits 1–5 (threshold 95, centered on a 60×60 white mask) returned 4,591 correct suggestions, 1 incorrect suggestion and 459 blanks. This excludes other symbols. The test split was also inspected during development. Real photos, handwriting and multiple marks require separate review.
