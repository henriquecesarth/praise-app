import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:image/image.dart' as img;

/// Limits of the profile photo, matching the API.
const photoMaxInputBytes = 10 * 1024 * 1024;
const photoMaxBytes = 200 * 1024;
const photoMaxSide = 512;
const photoMaxZoom = 4.0;

/// Largest side kept while editing: enough for the highest zoom at full size.
const _decodeMaxSide = 2048;

@immutable
class CropSquare {
  final double side;
  final double left;
  final double top;

  const CropSquare(this.side, this.left, this.top);

  ui.Rect get rect => ui.Rect.fromLTWH(left, top, side, side);
  ui.Offset get center => ui.Offset(left + side / 2, top + side / 2);
}

/// The square of the image being kept: never outside the picture, whatever was
/// asked. [x] and [y] are its centre, in image pixels.
CropSquare cropSquare(
  double width,
  double height, {
  required double zoom,
  required double x,
  required double y,
}) {
  final side = math.min(width, height) / zoom.clamp(1.0, photoMaxZoom);
  return CropSquare(
    side,
    (x - side / 2).clamp(0.0, math.max(0.0, width - side)),
    (y - side / 2).clamp(0.0, math.max(0.0, height - side)),
  );
}

/// Decodes with the platform codec, which applies the camera orientation,
/// reducing very large pictures on the way in.
Future<ui.Image> decodePhoto(Uint8List bytes) async {
  final buffer = await ui.ImmutableBuffer.fromUint8List(bytes);
  final descriptor = await ui.ImageDescriptor.encoded(buffer);
  final wide = descriptor.width >= descriptor.height;
  final longest = math.max(descriptor.width, descriptor.height);
  final limit = longest > _decodeMaxSide ? _decodeMaxSide : null;
  final codec = await descriptor.instantiateCodec(
    targetWidth: wide ? limit : null,
    targetHeight: wide ? null : limit,
  );
  try {
    return (await codec.getNextFrame()).image;
  } finally {
    codec.dispose();
    descriptor.dispose();
    buffer.dispose();
  }
}

/// Draws the chosen square and encodes it as a JPEG within the limits.
/// Re-encoding the pixels leaves behind the metadata of the original file.
Future<Uint8List> encodeCrop(ui.Image image, CropSquare square) async {
  final output = square.side.round().clamp(1, photoMaxSide);
  final target = ui.Rect.fromLTWH(0, 0, output.toDouble(), output.toDouble());

  final recorder = ui.PictureRecorder();
  ui.Canvas(recorder)
    // A transparent PNG would turn black as JPEG.
    ..drawRect(target, ui.Paint()..color = const ui.Color(0xFFFFFFFF))
    ..drawImageRect(
      image,
      square.rect,
      target,
      ui.Paint()..filterQuality = ui.FilterQuality.high,
    );
  final picture = recorder.endRecording();
  final drawn = await picture.toImage(output, output);
  final data = await drawn.toByteData(format: ui.ImageByteFormat.rawRgba);
  drawn.dispose();
  picture.dispose();
  if (data == null) {
    throw const PhotoTooLarge(
      'Não foi possível preparar a foto neste aparelho.',
    );
  }

  final pixels = img.Image.fromBytes(
    width: output,
    height: output,
    bytes: data.buffer,
    numChannels: 4,
    order: img.ChannelOrder.rgba,
  );
  for (final quality in const [88, 80, 70, 55]) {
    final jpeg = img.encodeJpg(pixels, quality: quality);
    if (jpeg.length <= photoMaxBytes) return jpeg;
  }
  throw const PhotoTooLarge(
    'Não foi possível reduzir a foto o suficiente. Tente outra imagem.',
  );
}

class PhotoTooLarge implements Exception {
  final String message;
  const PhotoTooLarge(this.message);

  @override
  String toString() => message;
}
