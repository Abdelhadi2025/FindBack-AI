import { DestroyRef, Directive, ElementRef, NgZone, afterNextRender, inject } from '@angular/core';

@Directive({ selector: '[fbAmbient]' })
export class Ambient {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private readonly destroy = inject(DestroyRef);

  constructor() {
    afterNextRender(() => this.zone.runOutsideAngular(() => {
      if (typeof window.matchMedia !== 'function') return;
      const quiet = window.matchMedia('(prefers-reduced-motion: reduce), (pointer: coarse)');
      let frame = 0;
      const clear = () => {
        cancelAnimationFrame(frame);
        this.element.style.removeProperty('--light-x');
        this.element.style.removeProperty('--light-y');
      };
      const move = (event: PointerEvent) => {
        if (quiet.matches || event.pointerType !== 'mouse') return;
        cancelAnimationFrame(frame);
        const { clientX, clientY } = event;
        frame = requestAnimationFrame(() => {
          const bounds = this.element.getBoundingClientRect();
          this.element.style.setProperty('--light-x', `${(clientX - bounds.left) / bounds.width * 16 - 8}px`);
          this.element.style.setProperty('--light-y', `${(clientY - bounds.top) / bounds.height * 16 - 8}px`);
        });
      };
      this.element.addEventListener('pointermove', move, { passive: true });
      this.element.addEventListener('pointerleave', clear);
      quiet.addEventListener('change', clear);
      this.destroy.onDestroy(() => {
        clear();
        this.element.removeEventListener('pointermove', move);
        this.element.removeEventListener('pointerleave', clear);
        quiet.removeEventListener('change', clear);
      });
    }));
  }
}
