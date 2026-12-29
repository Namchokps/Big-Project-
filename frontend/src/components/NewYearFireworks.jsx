import { useEffect, useRef, useState } from 'react';

export default function NewYearFireworks() {
  const canvasRef = useRef(null);
  const [visible, setVisible] = useState(true);
  const [showText, setShowText] = useState(false);
  const [fading, setFading] = useState(false);

  const handleClose = () => {
    setFading(true);
    setTimeout(() => setVisible(false), 1000);
  };

  useEffect(() => {
    if (!visible) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    let animId;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const handleResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', handleResize);

    const palettes = [
      ['#fffbeb', '#fde047', '#f59e0b', '#fbbf24'], // ทองแชมเปญหรู
      ['#ffffff', '#fef08a', '#34d399', '#6ee7b7'], // ทอง-เขียวมรกต
      ['#ffffff', '#fde68a', '#fb7185', '#f43f5e'], // ทอง-แดงทับทิม
      ['#ffffff', '#e0f2fe', '#38bdf8', '#fde047'], // ฟ้าเพชร-ทอง
    ];

    const particles = [];
    const shootingStars = [];

    const createBurst = (x, y, count = 65, forceGold = false) => {
      const palette = forceGold
        ? palettes[0]
        : palettes[Math.floor(Math.random() * palettes.length)];

      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
        const speed = 1.8 + Math.random() * 6.2;
        particles.push({
          x,
          y,
          px: x,
          py: y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          alpha: 1,
          decay: 0.013 + Math.random() * 0.015,
          size: 1.6 + Math.random() * 2.4,
          color: palette[Math.floor(Math.random() * palette.length)],
          twinkle: Math.random() > 0.35,
          phase: Math.random() * Math.PI * 2,
        });
      }
    };

    const createShootingStar = () => {
      const startX = width * (0.2 + Math.random() * 0.75);
      const startY = height * (0.05 + Math.random() * 0.25);
      const speed = 7 + Math.random() * 5;
      const angle = Math.PI * (0.68 + Math.random() * 0.14);
      shootingStars.push({
        x: startX,
        y: startY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        length: 70 + Math.random() * 60,
        alpha: 1,
        decay: 0.016 + Math.random() * 0.01,
      });
    };

    createBurst(width * 0.5, height * 0.42, 75, true);
    createBurst(width * 0.28, height * 0.35, 55);
    createShootingStar();

    const rapidInterval = setInterval(() => {
      const rx = width * (0.15 + Math.random() * 0.7);
      const ry = height * (0.18 + Math.random() * 0.48);
      createBurst(rx, ry, 50 + Math.floor(Math.random() * 25));
    }, 220);

    const starInterval = setInterval(() => {
      createShootingStar();
    }, 900);

    const timers = [
      // ครบ 3 วินาที: หยุดยิงรัว -> จุดพลุทองชุดใหญ่ + ค่อยๆ เฟดข้อความขึ้น
      setTimeout(() => {
        clearInterval(rapidInterval);
        createBurst(width * 0.5, height * 0.4, 95, true);
        createBurst(width * 0.32, height * 0.32, 65, true);
        createBurst(width * 0.68, height * 0.32, 65, true);
        setShowText(true);
      }, 3000),

      // พลุทองโปรยเบาๆ ระหว่างแสดงข้อความ
      setTimeout(() => createBurst(width * 0.22, height * 0.45, 50, true), 4100),
      setTimeout(() => createBurst(width * 0.78, height * 0.45, 50, true), 5200),
      setTimeout(() => createBurst(width * 0.5, height * 0.28, 60, true), 6200),

      // ค้างข้อความครบ 4 วินาที (3.0s -> 7.0s) แล้วค่อยๆ เลือนหายไปอย่างสมูท
      setTimeout(() => setFading(true), 7000),
      setTimeout(() => setVisible(false), 8100),
    ];

    let frame = 0;
    const animate = () => {
      frame += 1;
      ctx.clearRect(0, 0, width, height);

      for (let i = shootingStars.length - 1; i >= 0; i--) {
        const s = shootingStars[i];
        const tailX = s.x - (s.vx / Math.hypot(s.vx, s.vy)) * s.length;
        const tailY = s.y - (s.vy / Math.hypot(s.vx, s.vy)) * s.length;

        const grad = ctx.createLinearGradient(s.x, s.y, tailX, tailY);
        grad.addColorStop(0, `rgba(255, 251, 235, ${s.alpha})`);
        grad.addColorStop(0.35, `rgba(253, 224, 71, ${s.alpha * 0.7})`);
        grad.addColorStop(1, 'rgba(253, 224, 71, 0)');

        ctx.save();
        ctx.strokeStyle = grad;
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(tailX, tailY);
        ctx.stroke();

        ctx.fillStyle = `rgba(255, 255, 255, ${s.alpha})`;
        ctx.shadowBlur = 12;
        ctx.shadowColor = '#fde047';
        ctx.beginPath();
        ctx.arc(s.x, s.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        s.x += s.vx;
        s.y += s.vy;
        s.alpha -= s.decay;

        if (s.alpha <= 0) {
          shootingStars.splice(i, 1);
        }
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.px = p.x;
        p.py = p.y;
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.065;
        p.vx *= 0.975;
        p.vy *= 0.975;
        p.alpha -= p.decay;

        if (p.alpha <= 0) {
          particles.splice(i, 1);
          continue;
        }

        const flicker = p.twinkle
          ? 0.65 + 0.35 * Math.sin(frame * 0.12 + p.phase)
          : 1;
        const currentAlpha = Math.max(0, p.alpha * flicker);

        ctx.save();
        ctx.globalAlpha = currentAlpha;

        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size * 0.9;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.px, p.py);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();

        ctx.fillStyle = p.color;
        ctx.shadowBlur = 12;
        ctx.shadowColor = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      animId = requestAnimationFrame(animate);
    };

    animate();

    return () => {
      cancelAnimationFrame(animId);
      clearInterval(rapidInterval);
      clearInterval(starInterval);
      window.removeEventListener('resize', handleResize);
      timers.forEach(clearTimeout);
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      onClick={handleClose}
      className={`fixed inset-0 z-[100] flex items-center justify-center bg-black/65 backdrop-blur-[3px] cursor-pointer transition-opacity duration-1000 ease-in-out ${
        fading ? 'opacity-0' : 'opacity-100'
      }`}
    >
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Prompt:wght@300;400;500&family=Taviraj:wght@600;700&display=swap');

        @keyframes nyGoldShimmer {
          0% { background-position: 0% center; }
          100% { background-position: 200% center; }
        }
        @keyframes nyTwinkle {
          0%, 100% { opacity: 0.3; transform: scale(0.8) rotate(0deg); }
          50% { opacity: 1; transform: scale(1.2) rotate(15deg); }
        }
        .ny-luxury-title {
          font-family: 'Taviraj', serif;
          background: linear-gradient(
            90deg,
            #d97706 0%,
            #fde68a 25%,
            #ffffff 50%,
            #fde68a 75%,
            #d97706 100%
          );
          background-size: 200% auto;
          -webkit-background-clip: text;
          -webkit-text-fill-color: transparent;
          animation: nyGoldShimmer 6s linear infinite;
          filter: drop-shadow(0 0 18px rgba(251, 191, 36, 0.55));
        }
        .ny-luxury-sub {
          font-family: 'Prompt', sans-serif;
        }
        .ny-star {
          display: inline-block;
          animation: nyTwinkle 3.2s ease-in-out infinite;
        }
      `}</style>

      <canvas ref={canvasRef} className="absolute inset-0 pointer-events-none" />

      <div
        className={`relative z-10 mx-4 max-w-2xl text-center select-none transition-all duration-1000 ease-out ${
          showText
            ? 'opacity-100 scale-100 translate-y-0'
            : 'opacity-0 scale-95 translate-y-3 pointer-events-none'
        }`}
      >
        <span className="ny-star absolute -top-6 -left-2 text-amber-200 text-xl">✦</span>
        <span
          className="ny-star absolute -top-4 right-2 text-yellow-100 text-base"
          style={{ animationDelay: '1.1s' }}
        >
          ✧
        </span>
        <span
          className="ny-star absolute bottom-6 -right-3 text-amber-300 text-lg"
          style={{ animationDelay: '2s' }}
        >
          ✦
        </span>

        <div className="ny-luxury-sub inline-flex items-center gap-2 rounded-full border border-amber-300/60 bg-gradient-to-r from-amber-500/20 via-yellow-300/25 to-amber-500/20 px-4 py-1 text-[11px] sm:text-xs font-medium text-amber-100 shadow-[0_0_20px_rgba(251,191,36,0.3)] backdrop-blur-md mb-4 tracking-[0.22em]">
          <span>✦</span> HAPPY NEW YEAR 2027 <span>✦</span>
        </div>

        <h1 className="ny-luxury-title text-4xl sm:text-6xl font-bold tracking-wider leading-tight py-1">
          สวัสดีปีใหม่ ๒๕๗๐
        </h1>

        <p className="ny-luxury-sub mt-3 text-sm sm:text-lg font-light text-amber-50/95 drop-shadow-[0_2px_10px_rgba(0,0,0,0.6)] tracking-wide leading-relaxed">
          เริ่มต้นปีใหม่อย่างสดใส ปริ้นท์งานไว ส่งงานทัน ทุกโปรเจกต์ปังตลอดปี!
        </p>

        <p className="ny-luxury-sub mt-6 text-[11px] text-white/55 tracking-wide">
          (แตะที่ใดก็ได้เพื่อเข้าสู่หน้าตู้พิมพ์)
        </p>
      </div>
    </div>
  );
}
