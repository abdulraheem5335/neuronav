import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from "react-router-dom";
import "./index.css";
import { PROJECT } from "./content";
import Console from "./pages/Console";
import Home from "./pages/Home";
import Results from "./pages/Results";
import SettingsPage from "./pages/SettingsPage";

function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="h-7 w-7" aria-hidden>
        <rect width="32" height="32" rx="9" fill="#0f1a24" stroke="#1e3a4c" />
        <path d="M5 17h5l2.5-6 4 11 3-8 2 3H27" fill="none" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="text-[17px] font-semibold tracking-tight text-white">Neuro<span className="text-sky-400">nav</span></span>
    </Link>
  );
}

function Header() {
  const { pathname } = useLocation();
  const home = pathname === "/";
  const link = ({ isActive }: { isActive: boolean }) =>
    `rounded-full px-3.5 py-1.5 text-sm transition ${isActive ? "bg-white/10 text-white" : "text-slate-400 hover:text-white"}`;
  return (
    <header className="sticky top-0 z-30 border-b border-white/5 bg-[#090c11]/80 backdrop-blur-xl">
      <div className={`mx-auto flex h-16 items-center gap-6 px-6 ${home ? "max-w-6xl" : "max-w-[1600px]"}`}>
        <Logo />
        <nav className="hidden items-center gap-1 md:flex">
          <NavLink to="/" end className={link}>Overview</NavLink>
          <NavLink to="/demo" className={link}>Live demo</NavLink>
          <NavLink to="/results" className={link}>Results</NavLink>
        </nav>
        {home && (
          <nav className="ml-auto hidden items-center gap-5 text-sm text-slate-400 lg:flex">
            <a href="#how" className="hover:text-white">How it works</a>
            <a href="#safety" className="hover:text-white">Safety</a>
            <a href="#results" className="hover:text-white">Results</a>
            <a href="#team" className="hover:text-white">Team</a>
          </nav>
        )}
        <Link to="/demo" className={`${home ? "" : "ml-auto"} rounded-full bg-sky-400 px-4 py-1.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-300 md:hidden lg:inline-flex ${home ? "lg:ml-2" : ""}`}>
          {pathname === "/demo" ? "Live" : "Live demo"}
        </Link>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="border-t border-white/5">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-10 text-sm text-slate-500 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-4"><Logo /><span>{PROJECT.institution}</span></div>
        <div className="flex gap-6">
          <a href={PROJECT.repo} target="_blank" rel="noreferrer" className="hover:text-slate-300">GitHub</a>
          <Link to="/results" className="hover:text-slate-300">Results</Link>
          <Link to="/settings" className="hover:text-slate-300">Operator settings</Link>
        </div>
      </div>
    </footer>
  );
}

function Page({ title, lead, children }: { title: string; lead: string; children: React.ReactNode }) {
  useEffect(() => { document.title = `${title} · Neuronav`; }, [title]);
  return (
    <div className="mx-auto max-w-[1600px] px-4 py-6 lg:px-6">
      <div className="mb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-white">{title}</h1>
        <p className="mt-1 text-sm text-slate-500">{lead}</p>
      </div>
      {children}
    </div>
  );
}

function ScrollTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); if (pathname === "/") document.title = "Neuronav — uncertainty-gated BCI control"; }, [pathname]);
  return null;
}

function Shell() {
  return (
    <div className="flex min-h-screen flex-col">
      <ScrollTop />
      <Header />
      <main className="flex-1">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/demo" element={<Page title="Live demo" lead="Benchmark EEG streamed in real time through the full pipeline: decoding, uncertainty, gate and arm."><Console /></Page>} />
          <Route path="/results" element={<Page title="Results" lead="BCI Competition IV 2a · every trained run, its calibration and per-subject accuracy."><Results /></Page>} />
          <Route path="/settings" element={<Page title="Operator settings" lead="Arm connection, joint limits and reach targets. Changes require the operator token if one is set."><SettingsPage /></Page>} />
          <Route path="*" element={<Page title="Not found" lead="That page does not exist."><Link to="/" className="text-sky-400">Back to the overview</Link></Page>} />
        </Routes>
      </main>
      <Footer />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter><Shell /></BrowserRouter>
  </StrictMode>,
);
