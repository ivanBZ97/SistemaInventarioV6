import { Component, inject } from '@angular/core';
import { IonButton, IonContent, IonModal } from '@ionic/angular/standalone';
import { BUILD_INFO } from '../../core/build-info';
import { versionName } from '../../core/update';
import { MascotComponent } from '../mascot/mascot.component';
import { NewsService } from './news.service';

/** Hoja «Novedades»: qué cambió en la app. */
@Component({
  selector: 'app-news-sheet',
  imports: [IonButton, IonContent, IonModal, MascotComponent],
  template: `
    <ion-modal
      class="md-sheet"
      [isOpen]="news.isOpen()"
      (didDismiss)="news.isOpen.set(false)"
      [initialBreakpoint]="0.86"
      [breakpoints]="[0, 0.86]"
      [handle]="true"
    >
      <ng-template>
        <ion-content class="sheet">
          <div class="hero"><app-mascot mood="happy" [decorative]="true" /></div>
          <h2 class="md-headline-small">Novedades</h2>
          <p class="md-body-medium md-variant">{{ version }}</p>
          @for (e of news.editions(); track e.id) {
            <h3 class="md-title-medium">{{ e.title }}</h3>
            <ul>
              @for (n of e.notes; track n.title) {
                <li>
                  <span class="icon" aria-hidden="true">{{ n.icon }}</span>
                  <span>
                    <b class="md-body-large">{{ n.title }}</b>
                    <span class="md-body-medium md-variant">{{ n.text }}</span>
                  </span>
                </li>
              }
            </ul>
          }
          <ion-button expand="block" (click)="news.isOpen.set(false)">Entendido</ion-button>
        </ion-content>
      </ng-template>
    </ion-modal>
  `,
  styleUrls: ['../sheet.scss', './news-sheet.component.scss'],
})
export class NewsSheetComponent {
  readonly news = inject(NewsService);
  readonly version = versionName(BUILD_INFO.run);
}
