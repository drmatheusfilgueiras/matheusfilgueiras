import React from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';

const FACES = [
  { id: 'front', label: 'FR', title: 'Frente' },
  { id: 'back', label: 'TR', title: 'Trás' },
  { id: 'right', label: 'DIR', title: 'Direita' },
  { id: 'left', label: 'ESQ', title: 'Esquerda' },
  { id: 'top', label: 'SUP', title: 'Topo' },
  { id: 'bottom', label: 'INF', title: 'Base' },
];

// Compact orientation navigator: the cube follows the camera even while the
// model is rotated with the mouse, and every arrow turns the view by 90 degrees.
export default function CadViewCube({ cubeRef, ready, onView, onRotate }) {
  return (
    <div className="cad-nav-widget" role="group" aria-label="Orientação da câmera 3D">
      <button
        type="button" className="cad-nav-arrow cad-nav-arrow-up"
        aria-label="Girar a vista para cima" title="Girar 90° para cima"
        onClick={() => onRotate('up')} disabled={!ready}
      ><ChevronUp size={18} strokeWidth={2}/></button>
      <button
        type="button" className="cad-nav-arrow cad-nav-arrow-left"
        aria-label="Girar a vista para a esquerda" title="Girar 90° para a esquerda"
        onClick={() => onRotate('left')} disabled={!ready}
      ><ChevronLeft size={18} strokeWidth={2}/></button>
      <div className="cad-nav-stage">
        <div className="cad-nav-cube" ref={cubeRef}>
          {FACES.map(({ id, label, title }) => (
            <button
              key={id} type="button"
              className={'cad-nav-face cad-nav-face-' + id}
              title={'Vista: ' + title}
              aria-label={'Mostrar vista: ' + title}
              disabled={!ready}
              onClick={() => onView(id)}
            >{label}</button>
          ))}
        </div>
      </div>
      <button
        type="button" className="cad-nav-arrow cad-nav-arrow-right"
        aria-label="Girar a vista para a direita" title="Girar 90° para a direita"
        onClick={() => onRotate('right')} disabled={!ready}
      ><ChevronRight size={18} strokeWidth={2}/></button>
      <button
        type="button" className="cad-nav-arrow cad-nav-arrow-down"
        aria-label="Girar a vista para baixo" title="Girar 90° para baixo"
        onClick={() => onRotate('down')} disabled={!ready}
      ><ChevronDown size={18} strokeWidth={2}/></button>
    </div>
  );
}
