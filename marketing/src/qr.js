// Prints a QR code for a URL as rows of 0 and 1, using macOS CoreImage.
// Run: osascript -l JavaScript qr.js https://creavent.app
ObjC.import("CoreImage")
ObjC.import("AppKit")

function run(argv) {
  const filter = $.CIFilter.filterWithName("CIQRCodeGenerator")
  filter.setValueForKey($(argv[0]).dataUsingEncoding($.NSUTF8StringEncoding), "inputMessage")
  filter.setValueForKey($("Q"), "inputCorrectionLevel")
  const bitmap = $.NSBitmapImageRep.alloc.initWithCIImage(filter.valueForKey("outputImage"))
  const rows = []
  for (let y = 0; y < bitmap.pixelsHigh; y++) {
    let row = ""
    for (let x = 0; x < bitmap.pixelsWide; x++) {
      row += bitmap.colorAtXY(x, y).redComponent < 0.5 ? "1" : "0"
    }
    rows.push(row)
  }
  return rows.join("\n")
}
