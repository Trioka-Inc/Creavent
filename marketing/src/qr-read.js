// Prints the text of the QR code in an image file, to check that a poster scans.
// Run: osascript -l JavaScript qr-read.js ../out/poster-vendors.png
ObjC.import("CoreImage")
ObjC.import("Foundation")

function run(argv) {
  const image = $.CIImage.imageWithContentsOfURL($.NSURL.fileURLWithPath(argv[0]))
  const detector = $.CIDetector.detectorOfTypeContextOptions($("CIDetectorTypeQRCode"), $(), $())
  const found = detector.featuresInImage(image)
  const texts = []
  for (let i = 0; i < found.count; i++) texts.push(ObjC.unwrap(found.objectAtIndex(i).messageString))
  return texts.length ? texts.join(" ") : "NONE"
}
