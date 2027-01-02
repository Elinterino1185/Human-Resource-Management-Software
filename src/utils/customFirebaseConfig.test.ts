import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFirestoreConsoleUrl,
  parseFirebaseConfigInput,
  validateSchoolFirebaseConfig,
} from './customFirebaseConfig';

test('parseFirebaseConfigInput accepts valid JSON config', () => {
  const raw = JSON.stringify({
    apiKey: 'AIzaSyFakeTestKeyValue1234567890',
    authDomain: 'my-deped-school.firebaseapp.com',
    projectId: 'my-deped-school',
    storageBucket: 'my-deped-school.appspot.com',
    messagingSenderId: '123456789012',
    appId: '1:123456789012:web:abcdef123456',
  });
  const res = parseFirebaseConfigInput(raw);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.config.projectId, 'my-deped-school');
    assert.equal(res.config.firestoreDatabaseId, '(default)');
  }
});

test('parseFirebaseConfigInput accepts Firebase Console JS snippet without eval', () => {
  const snippet = `
    const firebaseConfig = {
      apiKey: "AIzaSyFakeTestKeyValue1234567890",
      authDomain: "sample-school-ph.firebaseapp.com",
      projectId: "sample-school-ph",
      appId: "1:9876543210:web:deadbeef1234",
      firestoreDatabaseId: "school-db-01"
    };
  `;
  const res = parseFirebaseConfigInput(snippet);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.config.projectId, 'sample-school-ph');
    assert.equal(res.config.firestoreDatabaseId, 'school-db-01');
  }
});

test('validateSchoolFirebaseConfig rejects invalid projectId or authDomain', () => {
  const badProject = validateSchoolFirebaseConfig({
    apiKey: 'AIzaSyFakeTestKeyValue1234567890',
    authDomain: 'valid.firebaseapp.com',
    projectId: 'Bad Project!',
    appId: '1:123456789012:web:abcdef123456',
  });
  assert.equal(badProject.ok, false);

  const badDomain = validateSchoolFirebaseConfig({
    apiKey: 'AIzaSyFakeTestKeyValue1234567890',
    authDomain: 'not a domain',
    projectId: 'valid-school',
    appId: '1:123456789012:web:abcdef123456',
  });
  assert.equal(badDomain.ok, false);
});

test('buildFirestoreConsoleUrl encodes project and default database IDs', () => {
  const url = buildFirestoreConsoleUrl('my-school-123', '(default)');
  assert.equal(
    url,
    'https://console.firebase.google.com/project/my-school-123/firestore/databases/(default)/data?openUpgradeDialog=true'
  );
});
