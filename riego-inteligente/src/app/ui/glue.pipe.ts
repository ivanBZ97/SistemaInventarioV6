import { Pipe, type PipeTransform } from '@angular/core';
import { glue } from '../core/format';

/** `{{ texto | glue }}`: cada cifra queda en la misma línea que su unidad. */
@Pipe({ name: 'glue' })
export class GluePipe implements PipeTransform {
  transform(text: string | null | undefined): string {
    return glue(text ?? '');
  }
}
