import { Directive, ElementRef, type OnDestroy, type OnInit, inject, input, output } from '@angular/core';

/**
 * Avisa cuándo el elemento entra o sale de la pantalla. Con `pauseHidden`, además detiene sus animaciones mientras no se
 * ve (clase `still`, en global.scss): no gastan batería.
 */
@Directive({ selector: '[appInView]' })
export class InViewDirective implements OnInit, OnDestroy {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private observer: IntersectionObserver | undefined;

  readonly pauseHidden = input(false);
  /** Franja de arriba (píxeles) que no cuenta como visible: el encabezado la tapa. */
  readonly topMargin = input(0);
  readonly appInView = output<boolean>();

  ngOnInit(): void {
    this.observer = new IntersectionObserver(
      ([entry]) => {
        if (this.pauseHidden()) this.el.classList.toggle('still', !entry.isIntersecting);
        this.appInView.emit(entry.isIntersecting);
      },
      { rootMargin: `${-this.topMargin()}px 0px 0px` },
    );
    this.observer.observe(this.el);
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
  }
}
