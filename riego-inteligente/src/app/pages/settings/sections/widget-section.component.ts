import { Component, type OnDestroy, type OnInit, computed, inject, signal } from '@angular/core';
import { App } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';
import { IonIcon, IonInput } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { addOutline, appsOutline } from 'ionicons/icons';
import { WidgetService, type WidgetStatus } from '../../../core/widget.service';
import { inputText } from '../../../ui/ion-events';
import { SnackbarService } from '../../../ui/snackbar.service';
import { SettingsForm } from '../settings-form';

/** Cómo se agrega a mano (también lo dice el aviso cuando el teléfono no deja hacerlo desde la app). */
const HOW_TO_ADD = 'Mantén presionado un espacio libre de la pantalla de inicio → Widgets → Riego Inteligente.';
/** El launcher puede agregar el widget un instante después de cerrar su aviso: se vuelve a mirar. */
const RECHECK_MS = 1500;

/** Ajustes → Widget: tu nombre para las frases del pasto y cómo poner el widget en la pantalla de inicio. */
@Component({
  selector: 'app-widget-section',
  imports: [IonIcon, IonInput],
  templateUrl: './widget-section.component.html',
  styleUrl: '../../../ui/list.scss',
})
export class WidgetSectionComponent implements OnInit, OnDestroy {
  readonly form = inject(SettingsForm);
  private widget = inject(WidgetService);
  private snackbar = inject(SnackbarService);

  readonly text = inputText;
  /** undefined: consultando · null: fuera del teléfono. */
  readonly status = signal<WidgetStatus | null | undefined>(undefined);
  readonly canPin = computed(() => !!this.status()?.canPin);

  readonly statusText = computed(() => {
    const s = this.status();
    if (s === undefined) return 'Consultando…';
    if (s === null) return `Solo en el teléfono. ${HOW_TO_ADD}`;
    if (s.installed > 1) return `Tienes ${s.installed} en la pantalla de inicio.`;
    if (s.installed === 1) return 'Ya está en tu pantalla de inicio.';
    return s.canPin ? 'Cuánto regar hoy, sin abrir la app.' : HOW_TO_ADD;
  });

  private resume?: PluginListenerHandle;
  private recheck?: ReturnType<typeof setTimeout>;
  private destroyed = false;

  constructor() {
    addIcons({ addOutline, appsOutline });
  }

  async ngOnInit(): Promise<void> {
    await this.load();
    if (this.status() === null) return;
    // Al volver del aviso de Android (o de la pantalla de inicio) se ve si ya quedó puesto.
    const handle = await App.addListener('resume', () => {
      void this.load();
      clearTimeout(this.recheck);
      this.recheck = setTimeout(() => void this.load(), RECHECK_MS);
    });
    if (this.destroyed) void handle.remove();
    else this.resume = handle;
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    clearTimeout(this.recheck);
    void this.resume?.remove();
  }

  async pin(): Promise<void> {
    if (!(await this.widget.pin())) this.snackbar.show(`Tu teléfono no deja agregarlo desde la app. ${HOW_TO_ADD}`);
  }

  private async load(): Promise<void> {
    const status = await this.widget.status();
    if (!this.destroyed) this.status.set(status);
  }
}
