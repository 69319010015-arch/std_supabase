'use client';

import { useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

interface Student {
  sid: number;
  sname: string;
  phone: string;
  image?: string | null;
  created_at: string;
}

const MAX_IMAGE_BYTES = 800 * 1024; // 800 KB
const STORAGE_BUCKET = 'student-images';

async function compressImageToBlob(file: File, maxBytes = MAX_IMAGE_BYTES): Promise<Blob> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพได้'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('ไฟล์ที่เลือกไม่ใช่รูปภาพที่ถูกต้อง'));
    image.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ไม่สามารถประมวลผลรูปภาพได้');

  let width = img.width;
  let height = img.height;
  const maxDim = 1280;
  if (width > maxDim || height > maxDim) {
    const ratio = Math.min(maxDim / width, maxDim / height);
    width = Math.round(width * ratio);
    height = Math.round(height * ratio);
  }

  let quality = 0.85;
  let blob: Blob | null = null;

  for (let attempt = 0; attempt < 8; attempt++) {
    canvas.width = width;
    canvas.height = height;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
    );
    if (blob && blob.size <= maxBytes) {
      return blob;
    }

    if (quality > 0.4) {
      quality -= 0.15;
    } else {
      width = Math.round(width * 0.75);
      height = Math.round(height * 0.75);
    }
  }

  if (!blob || blob.size > maxBytes) {
    throw new Error('ไม่สามารถลดขนาดรูปภาพให้ต่ำกว่า 800 KB ได้ กรุณาเลือกรูปอื่น');
  }
  return blob;
}

export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Modal & Form states
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [sidInput, setSidInput] = useState('');
  const [sname, setSname] = useState('');
  const [phone, setPhone] = useState('');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageBlob, setImageBlob] = useState<Blob | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const fetchStudents = async () => {
    setLoading(true);
    setError(null);
    const { data, error } = await supabase
      .from('student')
      .select('*')
      .order('sid', { ascending: true });

    if (error) {
      setError(error.message);
    } else {
      setStudents(data || []);
    }
    setLoading(false);
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setAuthLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      setAuthLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;
    let active = true;
    supabase
      .from('student')
      .select('*')
      .order('sid', { ascending: true })
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setError(error.message);
        } else {
          setStudents(data || []);
        }
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthMessage(null);
    setAuthSubmitting(true);

    if (isSignUp) {
      const { error } = await supabase.auth.signUp({ email: email.trim(), password });
      if (error) {
        setAuthError(error.message);
      } else {
        setAuthMessage('สมัครสมาชิกสำเร็จ! หากเปิดยืนยันอีเมลไว้ กรุณาตรวจสอบกล่องจดหมายของคุณ หรือลองเข้าสู่ระบบ');
        setIsSignUp(false);
      }
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) {
        setAuthError(error.message);
      }
    }
    setAuthSubmitting(false);
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
  };

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        String(s.sid).includes(q) ||
        s.sname.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q)
    );
  }, [students, search]);

  const openAddModal = () => {
    setEditingId(null);
    setSidInput('');
    setSname('');
    setPhone('');
    setImageUrl(null);
    setImageBlob(null);
    setError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (student: Student) => {
    setEditingId(student.sid);
    setSidInput(String(student.sid));
    setSname(student.sname);
    setPhone(student.phone);
    setImageUrl(student.image || null);
    setImageBlob(null);
    setError(null);
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingId(null);
    setSidInput('');
    setSname('');
    setPhone('');
    setImageUrl(null);
    setImageBlob(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sname.trim() || !phone.trim()) return;

    setSubmitting(true);
    setError(null);

    const targetSid = editingId !== null ? editingId : Number(sidInput.trim());
    if (editingId === null && (!Number.isInteger(targetSid) || targetSid <= 0)) {
      setError('กรุณากรอกรหัสนักศึกษา (sid) เป็นตัวเลขให้ถูกต้อง');
      setSubmitting(false);
      return;
    }

    let finalImageUrl = imageUrl;

    if (imageBlob) {
      const filePath = `${targetSid}-${Date.now()}.jpg`;
      const { error: uploadError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(filePath, imageBlob, {
          contentType: 'image/jpeg',
          upsert: true,
        });

      if (uploadError) {
        setError(`อัปโหลดรูปภาพไม่สำเร็จ: ${uploadError.message}`);
        setSubmitting(false);
        return;
      }

      const { data: publicData } = supabase.storage
        .from(STORAGE_BUCKET)
        .getPublicUrl(filePath);
      finalImageUrl = publicData.publicUrl;
    }

    if (editingId !== null) {
      const { error } = await supabase
        .from('student')
        .update({ sname: sname.trim(), phone: phone.trim(), image: finalImageUrl })
        .eq('sid', editingId);

      if (error) {
        setError(error.message);
      } else {
        closeModal();
        await fetchStudents();
      }
    } else {
      const { error } = await supabase
        .from('student')
        .insert([{ sid: targetSid, sname: sname.trim(), phone: phone.trim(), image: finalImageUrl }]);

      if (error) {
        setError(error.message);
      } else {
        closeModal();
        await fetchStudents();
      }
    }
    setSubmitting(false);
  };

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setCompressing(true);
    try {
      const compressedBlob = await compressImageToBlob(file);
      setImageBlob(compressedBlob);
      setImageUrl(URL.createObjectURL(compressedBlob));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการประมวลผลรูปภาพ');
    } finally {
      setCompressing(false);
      e.target.value = '';
    }
  };

  const handleDelete = async (sid: number, name: string) => {
    if (!confirm(`ต้องการลบข้อมูล "${name}" ใช่หรือไม่?`)) return;

    setError(null);
    const { error } = await supabase.from('student').delete().eq('sid', sid);
    if (error) {
      setError(error.message);
    } else {
      await fetchStudents();
    }
  };

  const handlePrintCard = (student: Student) => {
    const printWindow = window.open('', '_blank', 'width=480,height=340');
    if (!printWindow) {
      setError('กรุณาอนุญาต Pop-up เพื่อพิมพ์บัตรนักเรียน');
      return;
    }

    const photoHtml = student.image
      ? `<img src="${student.image}" alt="${student.sname}" class="photo" />`
      : `<div class="photo-placeholder">${student.sname.charAt(0)}</div>`;

    printWindow.document.write(`<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <title>บัตรนักเรียน - ${student.sid}</title>
  <style>
    @page {
      size: 85.6mm 54mm;
      margin: 0;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
      background: #f1f5f9;
    }
    .card {
      width: 85.6mm;
      height: 54mm;
      background: #ffffff;
      border-radius: 3mm;
      overflow: hidden;
      position: relative;
      display: flex;
      flex-direction: column;
      border: 0.3mm solid #cbd5e1;
      box-shadow: 0 2px 8px rgba(0,0,0,0.08);
    }
    .header {
      background: linear-gradient(90deg, #1e3a8a 0%, #2563eb 100%);
      color: #ffffff;
      padding: 2.8mm 4mm;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .header-title {
      font-size: 11pt;
      font-weight: 700;
      letter-spacing: 0.2px;
    }
    .header-sub {
      font-size: 7pt;
      opacity: 0.9;
    }
    .body {
      flex: 1;
      display: flex;
      align-items: center;
      gap: 4mm;
      padding: 3.5mm 4.5mm;
      position: relative;
      z-index: 1;
    }
    .photo {
      width: 21mm;
      height: 26mm;
      object-fit: cover;
      border-radius: 2mm;
      border: 0.5mm solid #1d4ed8;
      background: #eff6ff;
      flex-shrink: 0;
    }
    .photo-placeholder {
      width: 21mm;
      height: 26mm;
      border-radius: 2mm;
      border: 0.5mm solid #1d4ed8;
      background: #eff6ff;
      color: #1e40af;
      font-size: 18pt;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .info {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 1.8mm;
      min-width: 0;
    }
    .field-label {
      font-size: 6.5pt;
      color: #64748b;
      font-weight: 600;
    }
    .field-value {
      font-size: 8.5pt;
      color: #0f172a;
      font-weight: 700;
      word-break: break-word;
    }
    .sid-value {
      font-size: 9.5pt;
      color: #1e3a8a;
      font-family: monospace;
      font-weight: 700;
    }
    .footer-bar {
      height: 2.5mm;
      background: linear-gradient(90deg, #1e3a8a 0%, #3b82f6 60%, #93c5fd 100%);
    }
    @media print {
      body {
        background: none;
        min-height: auto;
        display: block;
      }
      .card {
        box-shadow: none;
        border: none;
        border-radius: 0;
      }
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div class="header-title">วิทยาลัยเทคนิคระยอง</div>
      <div class="header-sub">STUDENT ID CARD</div>
    </div>
    <div class="body">
      ${photoHtml}
      <div class="info">
        <div>
          <div class="field-label">รหัสนักเรียน</div>
          <div class="sid-value">${student.sid}</div>
        </div>
        <div>
          <div class="field-label">ชื่อ-นามสกุล</div>
          <div class="field-value">${student.sname}</div>
        </div>
        <div>
          <div class="field-label">เบอร์โทรศัพท์</div>
          <div class="field-value">${student.phone}</div>
        </div>
      </div>
    </div>
    <div class="footer-bar"></div>
  </div>
  <script>
    window.onload = function() {
      setTimeout(function() {
        window.print();
      }, 250);
    };
  </script>
</body>
</html>`);
    printWindow.document.close();
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        กำลังตรวจสอบสิทธิ์การเข้าใช้งาน...
      </div>
    );
  }

  if (!session) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-sm border border-slate-200/90 p-8 space-y-6">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 mx-auto rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-6 h-6">
                <path d="M11.7 2.805a.75.75 0 0 1 .6 0A60.65 60.65 0 0 1 22.83 8.72a.75.75 0 0 1-.231 1.337 49.948 49.948 0 0 0-9.902 3.912l-.003.002c-.114.06-.227.119-.34.18a.75.75 0 0 1-.707 0A50.88 50.88 0 0 0 7.5 12.173v-.224c0-.131.067-.248.172-.311a54.615 54.615 0 0 1 4.653-2.52.75.75 0 0 0-.65-1.352 56.123 56.123 0 0 0-4.78 2.589 1.858 1.858 0 0 0-.859 1.228 49.803 49.803 0 0 0-4.634-1.527.75.75 0 0 1-.231-1.337A60.653 60.653 0 0 1 11.7 2.805Z" />
                <path d="M13.06 15.473a48.45 48.45 0 0 1 7.666-3.282c.134 1.414.22 2.843.255 4.284a.75.75 0 0 1-.46.711 47.87 47.87 0 0 0-8.105 4.342.75.75 0 0 1-.832 0 47.87 47.87 0 0 0-8.104-4.342.75.75 0 0 1-.461-.71c.035-1.442.121-2.87.255-4.286.921.304 1.83.634 2.726.99v1.27a1.5 1.5 0 0 0-.14 2.508c-.09.38-.222.753-.397 1.11.452.213.901.434 1.346.66a6.727 6.727 0 0 0 .551-1.608 1.5 1.5 0 0 0 .14-2.67v-.645a48.549 48.549 0 0 1 3.44 1.667 2.25 2.25 0 0 0 2.12 0Z" />
              </svg>
            </div>
            <h1 className="text-xl font-bold text-slate-900">
              {isSignUp ? 'สมัครสมาชิกใหม่' : 'เข้าสู่ระบบจัดการข้อมูลนักศึกษา'}
            </h1>
            <p className="text-xs text-slate-500">
              กรุณาเข้าสู่ระบบด้วยบัญชี Supabase เพื่อใช้งาน
            </p>
          </div>

          {authError && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-3.5 py-2.5 rounded-xl text-xs">
              {authError}
            </div>
          )}
          {authMessage && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-3.5 py-2.5 rounded-xl text-xs">
              {authMessage}
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                อีเมล (Email)
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                รหัสผ่าน (Password)
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="อย่างน้อย 6 ตัวอักษร"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
            </div>
            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-xs transition disabled:opacity-50 cursor-pointer"
            >
              {authSubmitting
                ? 'กำลังดำเนินการ...'
                : isSignUp
                ? 'สมัครสมาชิก'
                : 'เข้าสู่ระบบ'}
            </button>
          </form>

          <div className="text-center text-xs text-slate-500">
            {isSignUp ? 'มีบัญชีอยู่แล้ว?' : 'ยังไม่มีบัญชีใช่ไหม?'}{' '}
            <button
              type="button"
              onClick={() => {
                setIsSignUp(!isSignUp);
                setAuthError(null);
                setAuthMessage(null);
              }}
              className="text-indigo-600 font-semibold hover:underline cursor-pointer"
            >
              {isSignUp ? 'เข้าสู่ระบบ' : 'สมัครสมาชิก'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      {/* Top Navbar */}
      <header className="bg-white border-b border-slate-200/80">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
                <path d="M11.7 2.805a.75.75 0 0 1 .6 0A60.65 60.65 0 0 1 22.83 8.72a.75.75 0 0 1-.231 1.337 49.948 49.948 0 0 0-9.902 3.912l-.003.002c-.114.06-.227.119-.34.18a.75.75 0 0 1-.707 0A50.88 50.88 0 0 0 7.5 12.173v-.224c0-.131.067-.248.172-.311a54.615 54.615 0 0 1 4.653-2.52.75.75 0 0 0-.65-1.352 56.123 56.123 0 0 0-4.78 2.589 1.858 1.858 0 0 0-.859 1.228 49.803 49.803 0 0 0-4.634-1.527.75.75 0 0 1-.231-1.337A60.653 60.653 0 0 1 11.7 2.805Z" />
                <path d="M13.06 15.473a48.45 48.45 0 0 1 7.666-3.282c.134 1.414.22 2.843.255 4.284a.75.75 0 0 1-.46.711 47.87 47.87 0 0 0-8.105 4.342.75.75 0 0 1-.832 0 47.87 47.87 0 0 0-8.104-4.342.75.75 0 0 1-.461-.71c.035-1.442.121-2.87.255-4.286.921.304 1.83.634 2.726.99v1.27a1.5 1.5 0 0 0-.14 2.508c-.09.38-.222.753-.397 1.11.452.213.901.434 1.346.66a6.727 6.727 0 0 0 .551-1.608 1.5 1.5 0 0 0 .14-2.67v-.645a48.549 48.549 0 0 1 3.44 1.667 2.25 2.25 0 0 0 2.12 0Z" />
              </svg>
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                ระบบจัดการข้อมูลนักศึกษา
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                ฐานข้อมูล: <span className="text-indigo-600 font-medium">Anuntida</span> | ตาราง:{' '}
                <span className="text-indigo-600 font-medium">public.student</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden sm:inline-block text-xs text-slate-500 mr-1">
              {session.user.email}
            </span>
            <button
              onClick={fetchStudents}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200/80 text-slate-700 rounded-lg transition cursor-pointer disabled:opacity-50"
            >
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={`w-4 h-4 text-slate-500 ${loading ? 'animate-spin' : ''}`}>
                <path fillRule="evenodd" d="M15.312 11.424a5.5 5.5 0 0 1-9.201 2.466l-.312-.311h2.433a.75.75 0 0 0 0-1.5H3.989a.75.75 0 0 0-.75.75v4.242a.75.75 0 0 0 1.5 0v-2.43l.31.31a7 7 0 0 0 11.712-3.138.75.75 0 0 0-1.449-.39Zm1.23-3.723a.75.75 0 0 0 .219-.53V2.929a.75.75 0 0 0-1.5 0V5.36l-.31-.31A7 7 0 0 0 3.239 8.188a.75.75 0 1 0 1.448.389A5.5 5.5 0 0 1 13.89 6.11l.311.31h-2.432a.75.75 0 0 0 0 1.5h4.243a.75.75 0 0 0 .53-.219Z" clipRule="evenodd" />
              </svg>
              รีเฟรช
            </button>
            <button
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg shadow-xs transition cursor-pointer"
            >
              + เพิ่มนักศึกษาใหม่
            </button>
            <button
              onClick={handleLogout}
              className="px-3 py-2 text-xs font-medium bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg transition cursor-pointer"
            >
              ออกจากระบบ
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-5">
        {error && !isModalOpen && (
          <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm flex items-center justify-between">
            <span>เกิดข้อผิดพลาด: {error}</span>
            <button onClick={() => setError(null)} className="text-red-500 hover:text-red-700 font-semibold">
              ✕
            </button>
          </div>
        )}

        {/* Search & Count Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative w-full sm:w-80">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2">
              <path fillRule="evenodd" d="M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM2 9a7 7 0 1 1 12.452 4.391l3.328 3.329a.75.75 0 1 1-1.06 1.06l-3.329-3.328A7 7 0 0 1 2 9Z" clipRule="evenodd" />
            </svg>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหาตามรหัส, ชื่อ หรือเบอร์โทร..."
              className="w-full pl-9 pr-4 py-2 text-sm bg-white border border-slate-200 rounded-xl text-slate-800 placeholder:text-slate-400 shadow-2xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition"
            />
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>ทั้งหมด:</span>
            <span className="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-600 font-semibold border border-indigo-100">
              {filteredStudents.length} คน
            </span>
          </div>
        </div>

        {/* Table Card */}
        <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/80 text-[11px] font-semibold text-slate-500 uppercase tracking-wider bg-slate-50/50">
                  <th className="py-3.5 px-5">รูปภาพ</th>
                  <th className="py-3.5 px-5">รหัสนักศึกษา (SID)</th>
                  <th className="py-3.5 px-5">ชื่อ - นามสกุล (SNAME)</th>
                  <th className="py-3.5 px-5">เบอร์โทรศัพท์ (PHONE)</th>
                  <th className="py-3.5 px-5 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-slate-400">
                      กำลังโหลดข้อมูล...
                    </td>
                  </tr>
                ) : filteredStudents.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-slate-400">
                      ไม่พบข้อมูลนักศึกษา
                    </td>
                  </tr>
                ) : (
                  filteredStudents.map((s) => (
                    <tr key={s.sid} className="hover:bg-slate-50/80 transition">
                      <td className="py-3.5 px-5">
                        {s.image ? (
                          <img
                            src={s.image}
                            alt={s.sname}
                            className="w-9 h-9 object-cover rounded-full border border-slate-200"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-indigo-50 border border-indigo-100 flex items-center justify-center text-xs font-semibold text-indigo-600">
                            {s.sname.charAt(0)}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-5 font-medium text-indigo-600">
                        {s.sid}
                      </td>
                      <td className="py-3.5 px-5 font-medium text-slate-800">
                        {s.sname}
                      </td>
                      <td className="py-3.5 px-5 text-slate-600">
                        {s.phone}
                      </td>
                      <td className="py-3.5 px-5 text-right space-x-2 whitespace-nowrap">
                        <button
                          onClick={() => openEditModal(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-indigo-50 text-indigo-600 hover:bg-indigo-100 rounded-md transition cursor-pointer"
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3.5 h-3.5">
                            <path d="m5.433 13.917 1.262-3.155A4 4 0 0 1 7.58 9.42l6.92-6.918a2.121 2.121 0 0 1 3 3l-6.92 6.918c-.383.383-.84.685-1.343.886l-3.154 1.262a.5.5 0 0 1-.65-.65Z" />
                            <path d="M3.5 5.75c0-.69.56-1.25 1.25-1.25H10A.75.75 0 0 0 10 3H4.75A2.75 2.75 0 0 0 2 5.75v9.5A2.75 2.75 0 0 0 4.75 18h9.5A2.75 2.75 0 0 0 17 15.25V10a.75.75 0 0 0-1.5 0v5.25c0 .69-.56 1.25-1.25 1.25h-9.5c-.69 0-1.25-.56-1.25-1.25v-9.5Z" />
                          </svg>
                          แก้ไข
                        </button>
                        <button
                          onClick={() => handleDelete(s.sid, s.sname)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-rose-50 text-rose-600 hover:bg-rose-100 rounded-md transition cursor-pointer"
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3.5 h-3.5">
                            <path fillRule="evenodd" d="M8.75 1A2.75 2.75 0 0 0 6 3.75v.443c-.795.077-1.584.176-2.365.298a.75.75 0 1 0 .23 1.482l.149-.022.841 10.518A2.75 2.75 0 0 0 7.596 19h4.807a2.75 2.75 0 0 0 2.742-2.53l.841-10.52.149.023a.75.75 0 0 0 .23-1.482A41.03 41.03 0 0 0 14 4.193V3.75A2.75 2.75 0 0 0 11.25 1h-2.5ZM10 4c.84 0 1.673.025 2.5.075V3.75c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.325C8.327 4.025 9.16 4 10 4ZM8.58 7.72a.75.75 0 0 0-1.5.06l.3 7.5a.75.75 0 1 0 1.5-.06l-.3-7.5Zm4.34.06a.75.75 0 1 0-1.5-.06l-.3 7.5a.75.75 0 1 0 1.5.06l.3-7.5Z" clipRule="evenodd" />
                          </svg>
                          ลบ
                        </button>
                        <button
                          onClick={() => handlePrintCard(s)}
                          title="พิมพ์บัตรนักเรียน"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-sky-50 text-sky-600 hover:bg-sky-100 rounded-md transition cursor-pointer"
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3.5 h-3.5">
                            <path fillRule="evenodd" d="M5 2.75C5 1.784 5.784 1 6.75 1h6.5c.966 0 1.75.784 1.75 1.75v3.552c.377.046.752.097 1.126.153A2.212 2.212 0 0 1 18 8.653v4.097A2.25 2.25 0 0 1 15.75 15h-.241l.305 1.984A1.75 1.75 0 0 1 14.084 19H5.915a1.75 1.75 0 0 1-1.73-2.016L4.492 15H4.25A2.25 2.25 0 0 1 2 12.75V8.653c0-1.082.775-2.034 1.874-2.198.374-.056.75-.107 1.126-.153V2.75Zm1.5 0v3.392a41.158 41.158 0 0 1 7 0V2.75a.25.25 0 0 0-.25-.25h-6.5a.25.25 0 0 0-.25.25Zm-1.083 11.75-.356 2.313a.25.25 0 0 0 .247.287h8.169a.25.25 0 0 0 .247-.287l-.356-2.313H5.417Z" clipRule="evenodd" />
                          </svg>
                          พิมพ์
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>

      {/* Modal for Add / Edit */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                {editingId !== null ? `แก้ไขข้อมูลนักศึกษา (${editingId})` : 'เพิ่มนักศึกษาใหม่'}
              </h2>
              <button
                onClick={closeModal}
                className="text-slate-400 hover:text-slate-600 text-lg leading-none cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {error && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg text-xs">
                  {error}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  รหัสนักศึกษา (SID)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{1,11}"
                  maxLength={11}
                  required
                  disabled={editingId !== null}
                  value={sidInput}
                  onChange={(e) => setSidInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="เช่น 6931901001"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 disabled:bg-slate-100 disabled:text-slate-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  ชื่อ - นามสกุล
                </label>
                <input
                  type="text"
                  required
                  value={sname}
                  onChange={(e) => setSname(e.target.value)}
                  placeholder="เช่น นายสมชาย ใจดี"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  เบอร์โทรศัพท์
                </label>
                <input
                  type="text"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="เช่น 0812345678"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  รูปภาพ (ย่อขนาดอัตโนมัติไม่เกิน 800 KB)
                </label>
                <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 border border-dashed border-slate-300">
                  {imageUrl ? (
                    <img
                      src={imageUrl}
                      alt="Preview"
                      className="w-12 h-12 object-cover rounded-lg border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-[11px] text-slate-400 shrink-0">
                      ไม่มีรูป
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleImageChange}
                      disabled={compressing}
                      className="w-full text-xs text-slate-600 file:mr-2 file:py-1 file:px-2.5 file:rounded-md file:border-0 file:text-xs file:font-medium file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 cursor-pointer"
                    />
                    {compressing && (
                      <p className="text-[11px] text-indigo-600 mt-1">กำลังบีบอัดรูปภาพ...</p>
                    )}
                  </div>
                  {imageUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setImageUrl(null);
                        setImageBlob(null);
                      }}
                      className="text-xs text-rose-600 hover:underline shrink-0 cursor-pointer"
                    >
                      ลบ
                    </button>
                  )}
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-4 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={submitting || compressing}
                  className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-xs transition disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'กำลังบันทึก...' : editingId !== null ? 'บันทึกการแก้ไข' : 'เพิ่มนักศึกษา'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
