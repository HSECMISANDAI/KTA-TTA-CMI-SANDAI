#!/usr/bin/env node
// Membuat ulang daftar karyawan terenkripsi (EMP_VAULT di index.html) dan akun Firebase Auth karyawan.
//
// Pemakaian (jalankan di komputer admin, BUKAN di repo publik):
//   1) Siapkan daftar karyawan sebagai CSV dengan kolom NIK dan Nama (pemisah koma atau titik koma).
//   2) Perbarui index.html saja:
//        node tools/karyawan/build-akun-karyawan.mjs karyawan.csv
//   3) Buat/perbarui akun Firebase Auth (butuh kunci service account dari Firebase Console):
//        npm install firebase-admin
//        GOOGLE_APPLICATION_CREDENTIALS=service-account.json node tools/karyawan/build-akun-karyawan.mjs karyawan.csv --apply
//      Admin & tim HSE otomatis diambil dari ADMIN_PID & KIMPER_ACCESS_PID di index.html.
//      Tambahkan --reset-password hanya bila rahasia.key hilang/diganti (semua karyawan harus login ulang).
//
// Password tiap karyawan diturunkan dari kunci rahasia di tools/karyawan/rahasia.key (dibuat otomatis
// pada pemakaian pertama). Simpan file itu baik-baik dan JANGAN diunggah ke GitHub: tanpa file itu,
// password berubah semua dan karyawan harus login ulang.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { randomBytes, createHmac, webcrypto } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const INDEX_HTML = join(HERE, '..', '..', 'index.html');
const SECRET_FILE = join(HERE, 'rahasia.key');

// Harus sama persis dengan index.html
const EMP_SALT = 'cmi-sandai-vault-v1', EMP_ITER = 100000;
const EMP_EMAIL_DOMAIN = 'karyawan.kta-tta-cmi-sandai.web.app';
function normalizeNik(s){ return (s||'').trim().toUpperCase().replace(/\s+/g,''); }
function normalizeName(s){
  return (s||'').toLowerCase().split(',')[0].replace(/\([^)]*\)/g,' ').replace(/[^a-z\s']/g,'').replace(/\s+/g,' ').trim();
}
function empEmail(nik){ return normalizeNik(nik).toLowerCase() + '@' + EMP_EMAIL_DOMAIN; }

const args = process.argv.slice(2);
const csvPath = args.find(a => !a.startsWith('--'));
const APPLY = args.includes('--apply');
const RESET_PW = args.includes('--reset-password'); // pakai bila rahasia.key hilang/diganti
// --admin=NIK1,NIK2 : admin TAMBAHAN selain ADMIN_PID di index.html (boleh hapus data KTA-TTA & SpeedGun)
const ADMIN_NIKS = new Set(((args.find(a => a.startsWith('--admin=')) || '').slice(8)).split(',').map(normalizeNik).filter(Boolean));
if(!csvPath){ console.error('Pemakaian: node build-akun-karyawan.mjs karyawan.csv [--apply]'); process.exit(1); }

// ---------- baca CSV ----------
function parseCsv(text){
  text = text.replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/)[0];
  const sep = (firstLine.split(';').length > firstLine.split(',').length) ? ';' : ',';
  const rows = []; let row = [], cur = '', q = false;
  for(let i = 0; i < text.length; i++){
    const c = text[i];
    if(q){
      if(c === '"' && text[i+1] === '"'){ cur += '"'; i++; }
      else if(c === '"') q = false;
      else cur += c;
    } else if(c === '"') q = true;
    else if(c === sep){ row.push(cur); cur = ''; }
    else if(c === '\n' || c === '\r'){
      if(c === '\r' && text[i+1] === '\n') i++;
      row.push(cur); rows.push(row); row = []; cur = '';
    } else cur += c;
  }
  if(cur !== '' || row.length){ row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ''));
}
const rows = parseCsv(readFileSync(csvPath, 'utf8'));
const header = rows.shift().map(h => h.trim().toLowerCase());
const iNik = header.findIndex(h => h === 'nik');
const iNama = header.findIndex(h => h === 'nama' || h === 'nama lengkap' || h === 'name');
if(iNik < 0 || iNama < 0){ console.error('CSV harus punya kolom "NIK" dan "Nama". Kolom yang ditemukan: ' + header.join(', ')); process.exit(1); }

const employees = []; const seen = new Set();
for(const r of rows){
  const nik = normalizeNik(r[iNik]); const nama = (r[iNama]||'').trim();
  if(!nik || !nama) continue;
  if(!/^[A-Z0-9._-]+$/.test(nik)){ console.warn('Lewati NIK tidak valid: ' + nik); continue; }
  if(!normalizeName(nama)){ console.warn('Lewati nama kosong setelah dinormalisasi: ' + nik); continue; }
  if(seen.has(nik)){ console.warn('NIK ganda, hanya yang pertama dipakai: ' + nik); continue; }
  seen.add(nik); employees.push({ nik, nama });
}
if(!employees.length){ console.error('Tidak ada data karyawan yang terbaca.'); process.exit(1); }

// ---------- kunci rahasia & password ----------
if(!existsSync(SECRET_FILE)){
  writeFileSync(SECRET_FILE, randomBytes(32).toString('base64') + '\n', { mode: 0o600 });
  console.log('Kunci rahasia baru dibuat: ' + SECRET_FILE + ' (simpan baik-baik, jangan diunggah).');
}
const SECRET = readFileSync(SECRET_FILE, 'utf8').trim();
const passwordFor = nik => createHmac('sha256', SECRET).update('emp-pw|' + nik).digest('base64url');

// ---------- enkripsi vault (format sama dengan empUnlock di index.html) ----------
const subtle = webcrypto.subtle; const enc = new TextEncoder();
const hex = b => Buffer.from(b).toString('hex'); const b64 = b => Buffer.from(b).toString('base64');
async function vaultEntry(e){
  const km = await subtle.importKey('raw', enc.encode(e.nik + '|' + normalizeName(e.nama)), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await subtle.deriveBits({ name:'PBKDF2', salt:enc.encode(EMP_SALT), iterations:EMP_ITER, hash:'SHA-256' }, km, 512));
  const key = await subtle.importKey('raw', bits.slice(32,64), 'AES-GCM', false, ['encrypt']);
  const iv = randomBytes(12);
  const ct = await subtle.encrypt({ name:'AES-GCM', iv }, key, enc.encode(JSON.stringify({ nik:e.nik, nama:e.nama, pw:passwordFor(e.nik) })));
  return [hex(bits.slice(0,16)), b64(iv) + '.' + b64(new Uint8Array(ct))];
}
// Sidik NIK (pid) — sama persis dengan phPidOf di index.html. Disimpan di akun supaya aturan database
// bisa memeriksa "data ini milik saya" (Pengawas Hebat) tanpa NIK polos.
async function pidOf(nik){
  const km = await subtle.importKey('raw', enc.encode(normalizeNik(nik)), 'PBKDF2', false, ['deriveBits']);
  return hex(new Uint8Array(await subtle.deriveBits({ name:'PBKDF2', salt:enc.encode('cmi-ph-pid-v1'), iterations:100000, hash:'SHA-256' }, km, 64)));
}
for(const e of employees) e.pid = await pidOf(e.nik);

const vault = {};
for(const e of employees){ const [id, val] = await vaultEntry(e); vault[id] = val; }

let html = readFileSync(INDEX_HTML, 'utf8');
// Admin & tim HSE diambil dari index.html (ADMIN_PID & KIMPER_ACCESS_PID), jadi cukup dirawat di satu tempat.
const adminPid = (html.match(/const ADMIN_PID = '([0-9a-f]+)'/) || [])[1];
const hseBlock = (html.match(/const KIMPER_ACCESS_PID = \[([\s\S]*?)\];/) || [])[1] || '';
const HSE_PIDS = new Set([...hseBlock.matchAll(/'([0-9a-f]+)'/g)].map(m => m[1]));
if(!adminPid || !HSE_PIDS.size){ console.error('ADMIN_PID / KIMPER_ACCESS_PID tidak ditemukan di index.html.'); process.exit(1); }
const isAdmin = e => e.pid === adminPid || ADMIN_NIKS.has(e.nik);
const isHse = e => isAdmin(e) || HSE_PIDS.has(e.pid);
console.log(`Tanda khusus: ${employees.filter(isAdmin).length} admin, ${employees.filter(isHse).length} tim HSE.`);
const re = /^const EMP_VAULT = \{.*\};$/m;
if(!re.test(html)){ console.error('Baris "const EMP_VAULT = {...};" tidak ditemukan di index.html.'); process.exit(1); }
html = html.replace(re, () => 'const EMP_VAULT = ' + JSON.stringify(vault) + ';');
writeFileSync(INDEX_HTML, html);
console.log(`index.html diperbarui: ${employees.length} karyawan.`);

// ---------- akun Firebase Auth ----------
if(!APPLY){
  console.log('Akun Firebase belum dibuat. Jalankan lagi dengan --apply (lihat petunjuk di atas file ini).');
  process.exit(0);
}
const { initializeApp, applicationDefault } = await import('firebase-admin/app');
const { getAuth } = await import('firebase-admin/auth');
initializeApp({ credential: applicationDefault() });
const fa = getAuth();

let created = 0, updated = 0, disabled = 0;
for(const e of employees){
  const email = empEmail(e.nik);
  const props = { email, emailVerified: true, password: passwordFor(e.nik), displayName: e.nama, disabled: false };
  let user;
  try{ user = await fa.getUserByEmail(email); }catch(err){ if(err.code !== 'auth/user-not-found') throw err; }
  if(user){ await fa.updateUser(user.uid, RESET_PW ? props : { displayName: e.nama, disabled: false }); updated++; }
  else{ user = await fa.createUser(props); created++; }
  const claims = { karyawan: true, nik: e.nik, pid: e.pid };
  if(isHse(e)) claims.hse = true;
  if(isAdmin(e)) claims.admin = true;
  await fa.setCustomUserClaims(user.uid, claims);
}
// Nonaktifkan akun karyawan yang sudah tidak ada di daftar (mis. resign)
let token;
do{
  const page = await fa.listUsers(1000, token);
  for(const u of page.users){
    if(u.customClaims && u.customClaims.karyawan === true && !seen.has(u.customClaims.nik) && !u.disabled){
      await fa.updateUser(u.uid, { disabled: true }); disabled++;
      console.log('Dinonaktifkan: ' + u.customClaims.nik + ' ' + (u.displayName||''));
    }
  }
  token = page.pageToken;
}while(token);
console.log(`Akun Firebase: ${created} dibuat, ${updated} diperbarui, ${disabled} dinonaktifkan.`);
