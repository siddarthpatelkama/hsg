import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'in.hsgtelangana.attendance',
  appName: 'HSG Telangana Attendance',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
