#include <CoreGraphics/CoreGraphics.h>
#include <ImageIO/ImageIO.h>
#include <errno.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(int argc, char **argv) {
    if (argc != 4) return 2;
    char *end = NULL;
    errno = 0;
    unsigned long number = strtoul(argv[3], &end, 10);
    if (errno || !argv[3][0] || argv[3][0] == '-' || *end || number == 0) return 3;

    CFURLRef input = CFURLCreateFromFileSystemRepresentation(NULL, (const UInt8 *)argv[1], strlen(argv[1]), false);
    if (!input) return 1;
    CGPDFDocumentRef doc = CGPDFDocumentCreateWithURL(input);
    CFRelease(input);
    if (!doc) return 1;
    int result = 1;
    CGContextRef context = NULL;
    CGColorSpaceRef colors = NULL;
    CGImageRef image = NULL;
    CGImageDestinationRef destination = NULL;
    CFURLRef output = NULL;
    if (CGPDFDocumentIsEncrypted(doc)) goto done;
    size_t count = CGPDFDocumentGetNumberOfPages(doc);
    if (number > count) { result = 3; goto done; }
    CGPDFPageRef page = CGPDFDocumentGetPage(doc, number);
    if (!page) goto done;
    CGRect box = CGPDFPageGetBoxRect(page, kCGPDFCropBox);
    double w = box.size.width, h = box.size.height;
    if (!isfinite(w) || !isfinite(h) || w <= 0 || h <= 0) goto done;
    int rotation = CGPDFPageGetRotationAngle(page) % 360;
    if (rotation < 0) rotation += 360;
    if (rotation == 90 || rotation == 270) { double swap = w; w = h; h = swap; }
    double scale = 1400.0 / fmax(w, h);
    double scaledW = w * scale, scaledH = h * scale;
    if (!isfinite(scaledW) || !isfinite(scaledH) || scaledW <= 0 || scaledH <= 0 || scaledW > 1400.001 || scaledH > 1400.001) goto done;
    size_t width = (size_t)fmin(1400, fmax(1, ceil(scaledW)));
    size_t height = (size_t)fmin(1400, fmax(1, ceil(scaledH)));
    colors = CGColorSpaceCreateDeviceRGB();
    if (!colors) goto done;
    context = CGBitmapContextCreate(NULL, width, height, 8, width * 4, colors, kCGImageAlphaNoneSkipLast | kCGBitmapByteOrder32Big);
    if (!context) goto done;
    CGContextSetRGBFillColor(context, 1, 1, 1, 1);
    CGContextFillRect(context, CGRectMake(0, 0, width, height));
    CGContextConcatCTM(context, CGPDFPageGetDrawingTransform(page, kCGPDFCropBox, CGRectMake(0, 0, width, height), 0, true));
    CGContextDrawPDFPage(context, page);
    image = CGBitmapContextCreateImage(context);
    if (!image) goto done;
    output = CFURLCreateFromFileSystemRepresentation(NULL, (const UInt8 *)argv[2], strlen(argv[2]), false);
    if (!output) goto done;
    destination = CGImageDestinationCreateWithURL(output, CFSTR("public.png"), 1, NULL);
    if (!destination) goto done;
    CGImageDestinationAddImage(destination, image, NULL);
    if (!CGImageDestinationFinalize(destination)) goto done;
    printf("%zu\n", count);
    result = 0;
done:
    if (destination) CFRelease(destination);
    if (output) CFRelease(output);
    if (image) CGImageRelease(image);
    if (context) CGContextRelease(context);
    if (colors) CGColorSpaceRelease(colors);
    CGPDFDocumentRelease(doc);
    return result;
}
