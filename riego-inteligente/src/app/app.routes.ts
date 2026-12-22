import { type Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  {
    path: 'dashboard',
    loadComponent: () => import('./pages/dashboard/dashboard.page').then((m) => m.DashboardPage),
  },
  {
    path: 'riegos',
    loadComponent: () => import('./pages/irrigations/irrigations.page').then((m) => m.IrrigationsPage),
  },
  {
    path: 'sensor',
    loadComponent: () => import('./pages/sensor/sensor-history.page').then((m) => m.SensorHistoryPage),
  },
  {
    path: 'settings',
    loadComponent: () => import('./pages/settings/settings.page').then((m) => m.SettingsPage),
  },
];
