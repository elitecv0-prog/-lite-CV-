import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getSampleCvForTemplate } from '../data/templates';
import { CvTemplate } from '../types/cv';
import { CvRenderer } from './CvRenderer';

interface Props {
  template: CvTemplate;
  priority?: boolean;
  showWatermark?: boolean;
}

export const TemplatePreviewThumb: React.FC<Props> = ({
  template,
  priority = false,
  showWatermark = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.36);

  const sampleCv = useMemo(() => {
    const base = getSampleCvForTemplate(template.id);
    if (template.hasPhoto && !base.photoDataUrl) {
      return { ...base, photoDataUrl: '/portraits/p1.jpg' };
    }
    return base;
  }, [template.id, template.hasPhoto]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateScale = () => {
      const width = el.clientWidth;
      if (width > 0) {
        setScale(width / 794);
      }
    };

    updateScale();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateScale);
      observer.observe(el);
      return () => observer.disconnect();
    }
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative w-full bg-white border border-slate-200/90 rounded-xl overflow-hidden shadow-[0_12px_30px_-10px_rgba(15,23,42,0.14)] pointer-events-none select-none"
      style={{ aspectRatio: '794 / 1123' }}
    >
      <div
        className="origin-top-left"
        style={{
          width: 794,
          height: 1123,
          transform: `scale(${scale})`,
        }}
      >
        <CvRenderer
          cv={sampleCv}
          layout={template.layout}
          accentColor={template.accentColor}
          hasPhoto={template.hasPhoto}
          showWatermark={showWatermark}
          fixedA4Width
          singlePage
          priority={priority}
        />
      </div>
    </div>
  );
};
