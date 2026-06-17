import React, { useState, useRef, useEffect, useCallback } from 'react';
import { collection, addDoc, getDocs, doc, setDoc, query, where, onSnapshot } from 'firebase/firestore';
import { signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, onAuthStateChanged, User } from 'firebase/auth';
import { db, auth } from './lib/firebase';
import { format } from 'date-fns';
import { toZonedTime } from 'date-fns-tz';
import { Camera, Download, Loader2, LogOut } from 'lucide-react';
import Papa from 'papaparse';

const LOG_CONFIG = [
  { type: 'Time In', sub: 'Regular Shift', cls: 'text-xl font-bold text-slate-700' },
  { type: 'Time Out', sub: 'Regular Shift', cls: 'text-xl font-bold text-slate-700' },
  { type: 'Break In', sub: 'Returning', cls: 'text-xl font-bold text-slate-700' },
  { type: 'Break Out', sub: 'Interval Start', cls: 'text-xl font-bold text-slate-700' },
  { type: 'Overtime In', sub: 'Extension', cls: 'text-xl font-bold text-slate-700' },
  { type: 'Overtime Out', sub: 'Extension End', cls: 'text-xl font-bold text-slate-700' },
  { type: 'DRD In', sub: 'Duty Relief Day', cls: 'text-xl font-bold text-amber-700' },
  { type: 'DRD Out', sub: 'Duty Relief Day', cls: 'text-xl font-bold text-amber-700' },
  { type: 'DRD Overtime In', sub: '', cls: 'text-sm font-bold text-red-800 leading-tight text-center px-4' },
  { type: 'DRD Overtime Out', sub: '', cls: 'text-sm font-bold text-red-800 leading-tight text-center px-4' },
];

const TIME_ZONE = 'Asia/Manila';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [isSignUp, setIsSignUp] = useState(false);
  const [authActionLoading, setAuthActionLoading] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [selectedType, setSelectedType] = useState<string | null>(null);
  const [dailyLogs, setDailyLogs] = useState<any[]>([]);
  const [loadingType, setLoadingType] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(new Date());

  // Password / Export State
  const [showExport, setShowExport] = useState(false);
  const [exportPassword, setExportPassword] = useState('');
  const [exportStart, setExportStart] = useState('');
  const [exportEnd, setExportEnd] = useState('');
  const [exportLoading, setExportLoading] = useState(false);

  // Auth Listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, []);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthActionLoading(true);
    try {
      if (isSignUp) {
        const userCredential = await createUserWithEmailAndPassword(auth, authEmail, authPassword);
        const newUser = userCredential.user;
        // Store user collection document
        await setDoc(doc(db, 'users', newUser.uid), {
          email: newUser.email,
          createdAt: new Date().getTime(),
          role: 'employee',
        });
      } else {
        await signInWithEmailAndPassword(auth, authEmail, authPassword);
      }
    } catch (err: any) {
      if (err.code === 'auth/operation-not-allowed') {
        setAuthError('Email/Password authentication is disabled. Please verify Firebase settings.');
      } else if (err.code === 'auth/invalid-credential') {
        setAuthError('Invalid email or password.');
      } else if (err.code === 'auth/email-already-in-use') {
        setAuthError('An account with this email already exists.');
      } else {
        setAuthError(err.message || 'Authentication failed');
      }
    } finally {
      setAuthActionLoading(false);
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
  };

  // Start Camera
  useEffect(() => {
    if (!user) return; // Only start camera if logged in
    let stream: MediaStream | null = null;
    const startCamera = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user' },
          audio: false,
        });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play();
          setCameraActive(true);
        }
      } catch (err) {
        console.error('Error accessing camera:', err);
      }
    };
    startCamera();
    return () => {
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
      }
    };
  }, [user]);

  // Live Philippine Time Update
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const getPhtTime = (date: Date) => toZonedTime(date, TIME_ZONE);

  // Fetch Daily Summary
  useEffect(() => {
    if (!user) return;
    
    const todayString = format(getPhtTime(new Date()), 'yyyy-MM-dd');
    const q = query(
      collection(db, 'logs'),
      where('userId', '==', user.uid),
      where('dateString', '==', todayString)
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const logsData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      logsData.sort((a: any, b: any) => a.timeString.localeCompare(b.timeString));
      setDailyLogs(logsData);
    });
    return () => unsubscribe();
  }, [user]);

  const capturePhoto = useCallback((): string | null => {
    if (!videoRef.current || !canvasRef.current) return null;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    
    // square capture
    const size = Math.min(video.videoWidth, video.videoHeight);
    const startX = (video.videoWidth - size) / 2;
    const startY = (video.videoHeight - size) / 2;

    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(video, startX, startY, size, size, 0, 0, size, size);
    
    return canvas.toDataURL('image/jpeg', 0.6);
  }, []);

  const submitLog = async () => {
    if (!user) {
      alert('You must be logged in.');
      return;
    }
    if (!selectedType) {
      alert('Please select an entry type first.');
      return;
    }

    const photoBase64 = cameraActive ? capturePhoto() : 'NO_IMAGE';

    setLoadingType(selectedType);
    try {
      const now = new Date();
      const phtDate = getPhtTime(now);
      
      await addDoc(collection(db, 'logs'), {
        logType: selectedType,
        timestamp: now.getTime(),
        dateString: format(phtDate, 'yyyy-MM-dd'),
        timeString: format(phtDate, 'HH:mm:ss'),
        selfieBase64: photoBase64,
        userId: user.uid,
        userEmail: user.email,
      });
      setSelectedType(null); // Reset selection
    } catch (err: any) {
      console.error(err);
      alert(`Error saving log: ${err.message}`);
    } finally {
      setLoadingType(null);
    }
  };

  const handleExport = async () => {
    if (exportPassword !== 'ExpoRtHR_ComandExecut18239') {
      alert('Incorrect password');
      return;
    }
    if (!exportStart || !exportEnd) {
      alert('Please select date range');
      return;
    }

    setExportLoading(true);
    try {
      const logsSnapshot = await getDocs(collection(db, 'logs'));
      const data: any[] = [];
      logsSnapshot.forEach((doc) => {
        const d = doc.data();
        if (d.dateString >= exportStart && d.dateString <= exportEnd) {
          data.push({
            'User Email': d.userEmail || '',
            Date: d.dateString,
            Time: d.timeString,
            'Log Type': d.logType,
            Image: d.selfieBase64 || '',
          });
        }
      });

      if (data.length === 0) {
        alert('No records found in this date range.');
        return;
      }

      data.sort((a, b) => {
        if (a.Date !== b.Date) return a.Date.localeCompare(b.Date);
        return a.Time.localeCompare(b.Time);
      });

      const csv = Papa.unparse(data);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `HR_AIO_Logs_${exportStart}_to_${exportEnd}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      
      setShowExport(false);
      setExportPassword('');
    } catch (err: any) {
      console.error(err);
      alert(`Export failed: ${err.message}`);
    } finally {
      setExportLoading(false);
    }
  };

  const phtDisplay = getPhtTime(currentTime);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F1F5F9] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#F1F5F9] flex items-center justify-center p-4">
        <div className="bg-white p-8 rounded-2xl shadow-sm border border-slate-200 w-full max-w-sm space-y-6">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 bg-blue-800 rounded mx-auto flex items-center justify-center text-white font-bold text-2xl">H</div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-800">HR_AIO</h1>
            <p className="text-slate-500 text-sm">{isSignUp ? 'Create a new account' : 'Sign in to continue'}</p>
          </div>

          <form onSubmit={handleAuth} className="space-y-4">
            <div>
              <label className="text-slate-500 text-[10px] font-bold uppercase tracking-wider mb-1 block">Email</label>
              <input
                type="email"
                required
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 text-slate-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-shadow"
              />
            </div>
            <div>
              <label className="text-slate-500 text-[10px] font-bold uppercase tracking-wider mb-1 block">Password</label>
              <input
                type="password"
                required
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 text-slate-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-shadow"
              />
            </div>

            {authError && <div className="text-red-500 text-xs font-semibold">{authError}</div>}

            <button
              type="submit"
              disabled={authActionLoading}
              className="w-full h-10 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 rounded-lg text-sm font-bold text-white transition-colors flex justify-center items-center gap-2 disabled:opacity-50 uppercase tracking-wider shadow-sm mt-2"
            >
              {authActionLoading && <Loader2 className="w-4 h-4 animate-spin" />}
              {isSignUp ? 'Sign Up' : 'Sign In'}
            </button>
          </form>

          <div className="text-center">
            <button
              type="button"
              onClick={() => setIsSignUp(!isSignUp)}
              className="text-xs font-semibold text-blue-600 hover:text-blue-800 transition-colors"
            >
              {isSignUp ? 'Already have an account? Sign In' : 'Need an account? Sign Up'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const loggedTypesForToday = new Set(dailyLogs.map(log => log.logType));

  return (
    <div className="min-h-screen bg-[#F1F5F9] text-[#1E293B] font-sans flex flex-col overflow-hidden select-none">
      
      {/* Top Bar: Identity and Time */}
      <header className="bg-white border-b border-slate-200 px-8 py-6 flex justify-between items-center shrink-0 shadow-sm z-10">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 bg-blue-800 rounded flex items-center justify-center text-white font-bold text-2xl uppercase shadow-inner">
             {user?.email?.[0] || 'H'}
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-800">
              HR_AIO <span className="text-slate-400 font-light text-base hidden sm:inline-block">| Attendance System</span>
            </h1>
            <div className="text-sm text-slate-500 font-medium">{user?.email}</div>
          </div>
        </div>
        <div className="flex items-center gap-6">
          <div className="text-right">
            <div className="text-2xl sm:text-3xl font-mono font-bold text-blue-900 tracking-wider">
              {format(phtDisplay, 'HH:mm:ss')}
            </div>
            <div className="text-[10px] sm:text-xs font-semibold text-slate-500 uppercase tracking-widest hidden sm:block">
              PHT (UTC+8) — MANILA, PH
            </div>
          </div>
          <div className="hidden sm:block w-px h-10 bg-slate-200"></div>
          <button 
            onClick={handleLogout}
            className="flex flex-col items-center gap-1 text-slate-400 hover:text-slate-600 transition-colors"
            title="Log Out"
          >
            <LogOut className="w-5 h-5" />
            <span className="text-[10px] uppercase font-bold tracking-widest hidden sm:block">Sign Out</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex flex-col lg:flex-row p-4 sm:p-8 gap-8 overflow-y-auto">
        {/* Left Section: Log Options Grid & Summary */}
        <section className="w-full lg:w-[480px] flex flex-col gap-6 content-start shrink-0">
          <div>
            <h2 className="text-sm font-bold text-slate-500 uppercase tracking-widest mb-2">Select Entry Type</h2>
            <div className="grid grid-cols-2 gap-4">
              {LOG_CONFIG.map((config) => {
                const isLogged = loggedTypesForToday.has(config.type);
                return (
                <button
                  key={config.type}
                  onClick={() => setSelectedType(config.type)}
                  disabled={loadingType !== null || isLogged}
                  className={`
                    h-24 bg-white border-2 rounded-xl transition-all flex flex-col items-center justify-center gap-1 group
                    disabled:opacity-50 disabled:cursor-not-allowed
                    active:scale-95 shadow-sm relative overflow-hidden
                    ${selectedType === config.type 
                      ? 'border-blue-600 bg-blue-50 ring-2 ring-blue-600 ring-offset-1' 
                      : isLogged
                        ? 'border-slate-100 bg-slate-50'
                        : 'border-slate-200 hover:border-blue-400'}
                  `}
                >
                  <span className={`${config.cls} ${isLogged ? 'opacity-50 text-slate-400' : ''}`}>{config.type}</span>
                  {config.sub && <span className={`text-[10px] uppercase font-medium ${isLogged ? 'opacity-50 text-slate-300' : 'text-slate-400'}`}>{config.sub}</span>}
                  {isLogged && (
                    <div className="absolute inset-0 bg-white/40 flex items-center justify-center">
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest bg-white px-2 py-1 rounded shadow-sm border border-slate-100">Logged</span>
                    </div>
                  )}
                </button>
              )})}
            </div>
          </div>

          <div>
            <h3 className="text-sm font-bold text-slate-500 uppercase tracking-widest mb-2">Today's Logs</h3>
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[10px] font-bold tracking-wider">
                  <tr>
                    <th className="px-4 py-3 w-32">Time</th>
                    <th className="px-4 py-3">Log Type</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dailyLogs.length > 0 ? (
                    dailyLogs.map(log => (
                      <tr key={log.id} className="hover:bg-slate-50/50 transition-colors">
                        <td className="px-4 py-3 font-mono font-medium text-slate-700">{log.timeString}</td>
                        <td className="px-4 py-3 text-slate-800 font-bold">{log.logType}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={2} className="px-4 py-8 text-center text-slate-400 font-medium">No logs recorded yet today</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Right Section: Biometric Capture */}
        <section className="flex-1 flex flex-col min-h-[400px]">
          <div className="mb-2">
            <h2 className="text-sm font-bold text-slate-500 uppercase tracking-widest">Biometric Verification</h2>
          </div>
          <div className="flex-1 bg-white border-2 border-slate-200 rounded-2xl flex flex-col items-center justify-center relative p-8 sm:p-12 overflow-hidden shadow-sm">
            <div className="absolute inset-0 bg-[radial-gradient(#e2e8f0_1px,transparent_1px)] [background-size:20px_20px] opacity-40"></div>
            
            {/* Scanner UI */}
            <div className="relative w-64 h-64 sm:w-80 sm:h-80 z-10 shrink-0">
              {/* Scanning Circle Border */}
              <div className="absolute inset-0 rounded-full border-[6px] border-slate-100"></div>
              {cameraActive && (
                <div className="absolute inset-0 rounded-full border-[6px] border-blue-600 border-t-transparent border-r-transparent rotate-45 animate-spin blur-[1px]"></div>
              )}
              
              {/* Camera Feed */}
              <div className="absolute inset-4 rounded-full bg-slate-900 flex flex-col items-center justify-center text-center overflow-hidden group">
                {!cameraActive && (
                  <div className="p-8 flex flex-col items-center">
                    <Camera className="w-12 h-12 sm:w-16 sm:h-16 text-slate-700 mb-4" />
                    <p className="text-slate-400 text-xs sm:text-sm font-medium">Align face within circle for full circumference scan</p>
                  </div>
                )}
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ${cameraActive ? 'opacity-100' : 'opacity-0'}`}
                />
                
                {/* HUD Overlay when active */}
                {cameraActive && (
                  <>
                    {/* Dark gradient overlay at bottom for text contrast */}
                    <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-slate-900/80 to-transparent"></div>
                    <div className="absolute bottom-6 px-4 py-1.5 bg-blue-900/60 backdrop-blur-sm text-blue-300 text-[10px] rounded border border-blue-500/50 uppercase tracking-tighter shadow-xl">
                      Live Camera Active
                    </div>
                  </>
                )}
              </div>

              {/* Calibration Markers */}
              <div className="absolute top-0 left-1/2 -translate-x-1/2 w-1 h-3 bg-blue-600 rounded-b-sm"></div>
              <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-1 h-3 bg-blue-600 rounded-t-sm"></div>
              <div className="absolute left-0 top-1/2 -translate-y-1/2 w-3 h-1 bg-blue-600 rounded-r-sm"></div>
              <div className="absolute right-0 top-1/2 -translate-y-1/2 w-3 h-1 bg-blue-600 rounded-l-sm"></div>
            </div>

            <canvas ref={canvasRef} className="hidden" />

            <div className="mt-8 sm:mt-10 flex flex-col items-center z-10 w-full max-w-[240px]">
              <div className="text-slate-400 text-[10px] sm:text-xs uppercase font-bold tracking-widest mb-2">Capture Mode</div>
              <button
                onClick={submitLog}
                disabled={!selectedType || loadingType !== null}
                className={`
                  w-full py-3 rounded-full font-bold uppercase tracking-widest shadow-md transition-all flex items-center justify-center gap-2 text-xs
                  ${!selectedType 
                    ? 'bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200 shadow-none' 
                    : 'bg-blue-600 hover:bg-blue-700 text-white active:scale-95 shadow-blue-600/30'}
                `}
              >
                {loadingType !== null ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Camera className="w-4 h-4" />
                    <span>{selectedType ? `Capture: ${selectedType}` : 'Select Type'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Footer: System Actions */}
      <footer className="bg-white border-t border-slate-200 px-4 sm:px-8 py-4 sm:h-16 flex items-center justify-between shrink-0 relative z-10">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse shadow-[0_0_8px_rgba(34,197,94,0.6)]"></div>
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Firebase Realtime DB: Synchronized</span>
        </div>
        
        <div className="flex items-center gap-4 relative">
          <div className="h-8 flex items-center px-3 bg-slate-50 rounded border border-slate-200 gap-3 shadow-sm">
            <span className="text-[10px] font-bold text-slate-400 block max-sm:hidden">EXPORT ADMIN</span>
            <div className="w-px h-4 bg-slate-200 max-sm:hidden"></div>
            <button 
              onClick={() => setShowExport(!showExport)}
              className="flex items-center gap-2 group transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-600 transition-colors" />
              <span className="text-[10px] font-bold text-slate-500 group-hover:text-blue-600 uppercase tracking-widest transition-colors">
                Export Records
              </span>
            </button>
          </div>

          {showExport && (
            <div className="absolute bottom-12 right-0 bg-white border border-slate-200 p-5 rounded-xl space-y-4 shadow-xl w-[300px] animate-in fade-in slide-in-from-bottom-2">
              <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                <Download className="w-4 h-4 text-blue-600" />
                Data Export
              </h3>
              <div className="space-y-3">
                <input
                  type="password"
                  placeholder="Export Password"
                  value={exportPassword}
                  onChange={(e) => setExportPassword(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 text-slate-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-shadow"
                />
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <label className="text-slate-500 text-[10px] font-bold uppercase tracking-wider mb-1 block">Start Date</label>
                    <input
                      type="date"
                      value={exportStart}
                      onChange={(e) => setExportStart(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 text-slate-800 rounded-lg px-2 py-1.5 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="text-slate-500 text-[10px] font-bold uppercase tracking-wider mb-1 block">End Date</label>
                    <input
                      type="date"
                      value={exportEnd}
                      onChange={(e) => setExportEnd(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 text-slate-800 rounded-lg px-2 py-1.5 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
                <div className="flex gap-2 pt-2">
                  <button
                    onClick={() => setShowExport(false)}
                    className="flex-1 px-4 py-2 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg text-xs font-bold text-slate-600 transition-colors uppercase tracking-wider"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleExport}
                    disabled={exportLoading}
                    className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 rounded-lg text-xs font-bold text-white transition-colors flex justify-center items-center gap-2 disabled:opacity-50 uppercase tracking-wider shadow-sm"
                  >
                    {exportLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                    Download
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </footer>
    </div>
  );
}

