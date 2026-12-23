import { Component, computed, inject } from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { downloadOutline } from 'ionicons/icons';
import { APK_URL, versionName } from '../../core/update';
import { UpdateService } from '../../core/update.service';

/** «Hay una versión nueva»: un toque la baja y abre el instalador, con el avance a la vista. */
@Component({
  selector: 'app-update-banner',
  imports: [IonIcon],
  template: `
    @if (updates.available()) {
      @if (updates.byBrowser()) {
        <a [href]="apkUrl"
          ><ion-icon name="download-outline" /><span
            ><b>{{ title() }}</b
            >{{ detail() }}</span
          ></a
        >
      } @else {
        <button type="button" [disabled]="updates.busy()" (click)="updates.install()">
          <ion-icon name="download-outline" />
          <span role="status">
            <b>{{ title() }}</b
            >{{ detail() }}
            @if (percent() !== null) {
              <i class="bar" aria-hidden="true"><i [style.width.%]="percent()"></i></i>
            }
          </span>
        </button>
      }
    }
  `,
  styleUrl: './update-banner.component.scss',
})
export class UpdateBannerComponent {
  readonly updates = inject(UpdateService);
  readonly apkUrl = APK_URL;

  readonly percent = computed(() => {
    const p = this.updates.progress();
    return p?.step === 'download' ? p.percent : null;
  });
  readonly title = computed(() => {
    const step = this.updates.progress()?.step;
    if (step === 'download') return `Bajando la versión nueva… ${this.percent()} %`;
    if (step === 'install') return 'Lista para instalar';
    if (step === 'denied') return 'Falta un permiso';
    if (step === 'failed') return 'No se pudo actualizar desde aquí';
    return `${versionName(this.updates.release()?.run)} disponible`;
  });
  readonly detail = computed(() => {
    switch (this.updates.progress()?.step) {
      case 'download':
        return 'No cierres la app.';
      case 'install':
        return 'Si Android lo pide, activa «Permitir de esta fuente» y vuelve atrás.';
      case 'denied':
        return 'Toca aquí y activa «Permitir de esta fuente» para poder instalarla.';
      case 'failed':
        return 'Toca para bajarla con el navegador e instálala encima: conserva tus datos.';
      default:
        return this.updates.byBrowser()
          ? 'Toca para bajarla e instálala encima: conserva tus datos.'
          : 'Toca para actualizar: conserva todos tus datos.';
    }
  });

  constructor() {
    addIcons({ downloadOutline });
  }
}
