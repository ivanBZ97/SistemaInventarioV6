import { Component, computed, inject } from '@angular/core';
import { IonIcon, IonInput, IonToggle } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { checkmarkOutline } from 'ionicons/icons';
import { DOG_COATS, DOG_NAME_MAX } from '../../../core/dog';
import { DogComponent } from '../../../ui/dog/dog.component';
import { inputChecked, inputText } from '../../../ui/ion-events';
import { SettingsForm } from '../settings-form';

/** Ajustes → Tu perrito: si pasea por el jardín, cómo se llama y su raza o color. */
@Component({
  selector: 'app-dog-section',
  imports: [DogComponent, IonIcon, IonInput, IonToggle],
  templateUrl: './dog-section.component.html',
  styleUrl: '../../../ui/list.scss',
  styles: `
    .preview {
      flex: none;
      width: 64px;
    }
  `,
})
export class DogSectionComponent {
  readonly form = inject(SettingsForm);
  readonly coats = DOG_COATS;
  readonly nameMax = DOG_NAME_MAX;
  readonly checked = inputChecked;
  readonly text = inputText;
  readonly dog = computed(() => ({ name: '', coat: this.form.dogCoat() }));

  constructor() {
    addIcons({ checkmarkOutline });
  }
}
