import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';

import '../domain/photo_crop.dart';

/// Drag or pinch to position the square; the slider zooms too.
class PhotoCropper extends StatefulWidget {
  final ui.Image image;
  final bool busy;
  final VoidCallback onCancel;
  final ValueChanged<CropSquare> onConfirm;

  const PhotoCropper({
    super.key,
    required this.image,
    required this.busy,
    required this.onCancel,
    required this.onConfirm,
  });

  @override
  State<PhotoCropper> createState() => _PhotoCropperState();
}

class _PhotoCropperState extends State<PhotoCropper> {
  double _zoom = 1;
  late Offset _center = Offset(widget.image.width / 2, widget.image.height / 2);
  double _zoomAtStart = 1;

  CropSquare get _square => cropSquare(
    widget.image.width.toDouble(),
    widget.image.height.toDouble(),
    zoom: _zoom,
    x: _center.dx,
    y: _center.dy,
  );

  void _move(ScaleUpdateDetails details, double side) => setState(() {
    _zoom = (_zoomAtStart * details.scale).clamp(1.0, photoMaxZoom);
    // Screen pixels to image pixels, staying inside the picture.
    final square = _square;
    _center = square.center - details.focalPointDelta * (square.side / side);
    _center = _square.center;
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        LayoutBuilder(
          builder: (context, constraints) {
            final side = math.min(280.0, constraints.maxWidth);
            return Semantics(
              label: 'Recorte da foto. Arraste para posicionar.',
              child: RawGestureDetector(
                key: const ValueKey('photo_crop_area'),
                gestures: {
                  _ClaimingScaleRecognizer:
                      GestureRecognizerFactoryWithHandlers<
                        _ClaimingScaleRecognizer
                      >(
                        _ClaimingScaleRecognizer.new,
                        (recognizer) => recognizer
                          ..onStart = ((_) => _zoomAtStart = _zoom)
                          ..onUpdate = (details) => _move(details, side),
                      ),
                },
                child: ClipOval(
                  child: CustomPaint(
                    size: Size.square(side),
                    painter: _CropPainter(widget.image, _square.rect),
                  ),
                ),
              ),
            );
          },
        ),
        Semantics(
          label: 'Zoom da foto',
          child: Slider(
            value: _zoom,
            min: 1,
            max: photoMaxZoom,
            onChanged: (value) => setState(() => _zoom = value),
          ),
        ),
        Wrap(
          alignment: WrapAlignment.center,
          spacing: 8,
          children: [
            TextButton(
              onPressed: widget.busy ? null : widget.onCancel,
              child: const Text('Cancelar'),
            ),
            FilledButton(
              onPressed: widget.busy ? null : () => widget.onConfirm(_square),
              child: Text(widget.busy ? 'Enviando...' : 'Usar esta foto'),
            ),
          ],
        ),
      ],
    );
  }
}

/// Takes the pointer as soon as it lands: the page around the crop scrolls
/// vertically and would otherwise win the drag.
class _ClaimingScaleRecognizer extends ScaleGestureRecognizer {
  @override
  void addAllowedPointer(PointerDownEvent event) {
    super.addAllowedPointer(event);
    resolve(GestureDisposition.accepted);
  }
}

class _CropPainter extends CustomPainter {
  final ui.Image image;
  final Rect source;

  const _CropPainter(this.image, this.source);

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawImageRect(
      image,
      source,
      Offset.zero & size,
      Paint()..filterQuality = FilterQuality.medium,
    );
  }

  @override
  bool shouldRepaint(_CropPainter old) =>
      old.image != image || old.source != source;
}
