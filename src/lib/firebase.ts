import { initializeApp } from 'firebase/app';
import { initializeFirestore } from 'firebase/firestore';
import { getAuth } from 'firebase/auth';
import config from '../../firebase-applet-config.json';

const app = initializeApp(config);
export const db = initializeFirestore(app, {}, 'ai-studio-13fd2140-6e4a-4444-ac89-4456d1f68def');
export const auth = getAuth(app);
