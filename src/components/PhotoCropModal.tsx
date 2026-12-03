import React, { useEffect, useRef, useState } from 'react';
import { Check, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { TemplateLayout } from '../types/cv';

export function getTemplatePhotoShape(layout: TemplateLayout): 'circle' | 'square' {
  return layout === 'photo-circle-left' || layout === 'top-banner' ? 'circle' : 'square';
}

interface PhotoCropModalProps {
  open: boolean;
  imageSrc: string;
  shape: 'circle' | 'square';
  onConfirm: (croppedDataUrl: string) => void;
  onClose: () => void;
}

const CROP_VIEWPORT_PX = 260;
const OUTPUT_SIZE_PX = 320;

export const PhotoCropModal: React.FC<PhotoCropModalProps> = ({
  open,
  imageSrc,
  shape,
  onConfirm,
  onClose,
}) => {
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [zoom, setZoom] = useState<number>(1);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragStartRef = useRef<{ pointerX: number; pointerY: number; origX: number; origY: number } | null>(
    null
  );

  useEffect(() => {
    if (!open || !imageSrc) return;
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    const img = new Image();
    img.onload = () => {
      setNaturalSize({ w: img.naturalWidth || img.width, h: img.naturalHeight || img.height });
    };
    img.src = imageSrc;
  }, [open, imageSrc]);

  if (!open || !imageSrc) return null;

  const baseScale =
    naturalSize.w > 0 && naturalSize.h > 0
      ? Math.max(CROP_VIEWPORT_PX / naturalSize.w, CROP_VIEWPORT_PX / naturalSize.h)
      : 1;
  const effectiveScale = baseScale * zoom;
  const displayW = naturalSize.w * effectiveScale;
  const displayH = naturalSize.h * effectiveScale;

  const clampOffset = (nextX: number, nextY: number, currentZoom = zoom) => {
    const s = baseScale * currentZoom;
    const dw = naturalSize.w * s;
    const dh = naturalSize.h * s;
    const maxX = Math.max(0, (dw - CROP_VIEWPORT_PX) / 2);
    const maxY = Math.max(0, (dh - CROP_VIEWPORT_PX) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, nextX)),
      y: Math.max(-maxY, Math.min(maxY, nextY)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.pointerX;
    const dy = e.clientY - dragStartRef.current.pointerY;
    setOffset(clampOffset(dragStartRef.current.origX + dx, dragStartRef.current.origY + dy));
  };

  const handlePointerUp = () => {
    dragStartRef.current = null;
  };

  const handleConfirm = () => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = OUTPUT_SIZE_PX;
      canvas.height = OUTPUT_SIZE_PX;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const ratio = OUTPUT_SIZE_PX / CROP_VIEWPORT_PX;
      const drawW = displayW * ratio;
      const drawH = displayH * ratio;
      const drawX = (OUTPUT_SIZE_PX - drawW) / 2 + offset.x * ratio;
      const drawY = (OUTPUT_SIZE_PX - drawH) / 2 + offset.y * ratio;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, OUTPUT_SIZE_PX, OUTPUT_SIZE_PX);
      ctx.drawImage(img, drawX, drawY, drawW, drawH);
      onConfirm(canvas.toDataURL('image/jpeg', 0.86));
    };
    img.src = imageSrc;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/75 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-[#0F172A] font-display">
              Recadrer la photo de profil
            </h3>
            <p className="text-[11px] text-[#64748B]">
              Cadre {shape === 'circle' ? 'rond' : 'carré'} adapté à votre modèle actif
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex flex-col items-center space-y-4">
          {/* Interactive Crop Frame */}
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`relative overflow-hidden bg-slate-900 select-none touch-none cursor-grab active:cursor-grabbing border-4 border-[#C9A24D] shadow-md ${
              shape === 'circle' ? 'rounded-full' : 'rounded-2xl'
            }`}
            style={{ width: CROP_VIEWPORT_PX, height: CROP_VIEWPORT_PX }}
          >
            {naturalSize.w > 0 && (
              <img
                src={imageSrc}
                alt="Aperçu du recadrage"
                draggable={false}
                className="absolute max-w-none pointer-events-none select-none"
                style={{
                  width: `${displayW}px`,
                  height: `${displayH}px`,
                  left: '50%',
                  top: '50%',
                  transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
                }}
              />
            )}
          </div>

          <p className="text-[11px] text-[#64748B] text-center">
            Faites glisser la photo pour centrer votre visage puis ajustez le zoom.
          </p>

          {/* Zoom Controls */}
          <div className="w-full flex items-center gap-3 px-2">
            <ZoomOut className="w-4 h-4 text-[#64748B] shrink-0" />
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={(e) => {
                const nextZoom = Number(e.target.value);
                setZoom(nextZoom);
                setOffset((prev) => clampOffset(prev.x, prev.y, nextZoom));
              }}
              className="flex-1 accent-[#C9A24D]"
            />
            <ZoomIn className="w-4 h-4 text-[#64748B] shrink-0" />
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setOffset({ x: 0, y: 0 });
              }}
              title="Réinitialiser"
              className="p-1.5 rounded-lg border border-slate-200 text-[#64748B] hover:text-[#0F172A]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="px-4 py-3 border-t border-slate-100 bg-[#F8FAFC] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-[#0F172A] hover:bg-slate-50 min-h-[40px]"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-2 text-xs font-bold text-[#0F172A] shadow-sm min-h-[40px]"
          >
            <Check className="w-4 h-4" />
            Appliquer cette photo
          </button>
        </div>
      </div>
    </div>
  );
};
