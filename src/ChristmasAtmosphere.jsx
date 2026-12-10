import React, { createContext, useContext, useEffect, useState } from 'react';
import { Pause, Play, Sparkles, TreePine } from 'lucide-react';

const ChristmasMotion = createContext(null);
export function ChristmasAtmosphere({children}) {
  const [preference,setPreference]=useState(()=>{try{return localStorage.getItem('onyx-christmas-motion');}catch{return null;}});
  const [reduced,setReduced]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [hidden,setHidden]=useState(document.hidden);
  const enabled=preference==='playing'||(preference!=='paused'&&!reduced);
  useEffect(()=>{
    const media=matchMedia('(prefers-reduced-motion: reduce)'),onMotion=()=>setReduced(media.matches),onVisibility=()=>setHidden(document.hidden);
    media.addEventListener('change',onMotion);document.addEventListener('visibilitychange',onVisibility);
    return()=>{media.removeEventListener('change',onMotion);document.removeEventListener('visibilitychange',onVisibility);};
  },[]);
  function toggle(){const next=enabled?'paused':'playing';setPreference(next);try{localStorage.setItem('onyx-christmas-motion',next);}catch{}}
  return <ChristmasMotion.Provider value={{enabled,toggle}}><div className={`christmas-atmosphere ${enabled?'christmas-motion-enabled':''} ${!enabled||hidden?'christmas-motion-paused':''}`}>{children}</div></ChristmasMotion.Provider>;
}

export function ChristmasMotionButton({showLabel=false}) {
  const {enabled,toggle}=useContext(ChristmasMotion);
  const label=enabled?'Pause Christmas effects':'Play Christmas effects';
  const Icon=enabled?Pause:Play;
  return <button type="button" className={`christmas-motion-button ${showLabel?'with-label':''}`} onClick={toggle} aria-label={label} aria-pressed={!enabled} title={label}><Icon size={16}/>{showLabel&&<span>{label}</span>}</button>;
}

export function ChristmasSnow({className=''}) {
  return <div className={`christmas-snow ${className}`} aria-hidden="true">{Array.from({length:24},(_,i)=><span className={`christmas-decoration christmas-snowflake ${i%5===0?'snow-star':''}`} key={i} style={{'--snow-left':`${(i*37+8)%100}%`,'--snow-delay':`${-i*1.7}s`,'--snow-duration':`${12+i%7*2}s`,'--snow-size':`${i%5===0?11:3+i%3}px`,'--snow-drift':`${i%2?24:-18}px`,'--snow-opacity':i%5===0?'.48':'.36'}}>{i%5===0?'✧':''}</span>)}</div>;
}

export function ChristmasGarland() {
  return <div className="christmas-garland" aria-hidden="true">
    <svg viewBox="0 0 1200 48" preserveAspectRatio="xMidYMin slice" fill="none">
      <defs>
        <g id="pine-branch">
          <path d="M-42 2 44 10" stroke="#77643a" strokeWidth="2"/>
          {Array.from({length:9},(_,i)=><g key={i} transform={`translate(${i*9-35} ${i*.8+2})`}><path d="M0 0-15-13M0 0-16 9M0 0-9-17M0 0-8 14" stroke={i%2?'#355444':'#254637'} strokeWidth="2" strokeLinecap="round"/></g>)}
        </g>
      </defs>
      {Array.from({length:16},(_,i)=><use key={i} href="#pine-branch" transform={`translate(${i*82} -1) rotate(${i%2?8:-6})`}/>)}
      <path d="M0 12Q50 33 100 12T200 12T300 12T400 12T500 12T600 12T700 12T800 12T900 12T1000 12T1100 12T1200 12" stroke="#b196554f" strokeWidth="1"/>
      {Array.from({length:24},(_,i)=><g className="christmas-decoration festive-bulb" key={i} style={{animationDelay:`${i%5*.5}s`}} transform={`translate(${i*50+25} ${i%2?18:23})`}><path d="M0-7V0" stroke="#ae9558"/><ellipse cy="3" rx="3" ry="4.5" fill={i%5===0?'#b85146':'#f2d48d'}/><ellipse cy="3" rx="6" ry="8" fill={i%5===0?'#b851461c':'#f2d48d1c'}/></g>)}
    </svg>
  </div>;
}

export function ChristmasBanner() {
  return <section className="christmas-banner" aria-label="Christmas celebration">
    <ChristmasSnow/>
    <div className="christmas-banner-mark" aria-hidden="true"><TreePine size={28} strokeWidth={1.3}/><Sparkles className="christmas-decoration" size={12}/></div>
    <div className="christmas-banner-copy"><span>THE SEASON OF TOGETHERNESS</span><strong>Merry Christmas, Onyx family.</strong></div>
    <div className="christmas-banner-wish"><span className="christmas-decoration holiday-star" aria-hidden="true">✧</span><span>May your days be<br/><b>merry & bright.</b></span></div>
    <svg className="banner-holly" viewBox="0 0 180 100" aria-hidden="true" fill="none"><path d="m175 98-95-62M175 98 120 7M175 98 50 85" stroke="#ac935a" strokeOpacity=".45"/>{[0,1,2,3,4,5].map(i=><g key={i} transform={`translate(${157-i*13} ${86-i*8}) rotate(-34)`}><path d="M0 0Q-14-30-26-28Q-21-6 0 0" fill="#36533e"/><path d="M0 0Q10-30 22-29Q19-6 0 0" fill="#2b4634"/></g>)}<circle cx="157" cy="78" r="5" fill="#b96558"/><circle cx="147" cy="84" r="5" fill="#9c4944"/><circle cx="157" cy="89" r="5" fill="#c18261"/></svg>
    <ChristmasMotionButton/>
  </section>;
}

export function ChristmasTree({className=''}) {
  return <svg className={`holiday-art christmas-tree ${className}`} viewBox="0 0 360 260" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="festive-gold" x1="110" y1="25" x2="300" y2="255" gradientUnits="userSpaceOnUse"><stop stopColor="#f6dda0"/><stop offset=".5" stopColor="#c49a48"/><stop offset="1" stopColor="#f5d991"/></linearGradient>
      <linearGradient id="festive-tree" x1="150" y1="85" x2="270" y2="230" gradientUnits="userSpaceOnUse"><stop stopColor="#314b36"/><stop offset="1" stopColor="#172c24"/></linearGradient>
      <radialGradient id="festive-glow"><stop stopColor="#e8b95c" stopOpacity=".13"/><stop offset="1" stopColor="#e8b95c" stopOpacity="0"/></radialGradient>
    </defs>
    <circle className="christmas-decoration tree-halo" cx="228" cy="135" r="124" fill="url(#festive-glow)"/>
    <circle cx="228" cy="135" r="104" stroke="#dabd7730" strokeDasharray="1 8"/>
    <path d="M109 0V49M312 0V67M155 0V25" stroke="#c5aa715c"/>
    <path className="christmas-decoration tree-hanging-star" d="m155 26 2 5 6 1-4 4 1 6-5-3-5 3 1-6-4-4 6-1Z" fill="#dfbf77"/>
    <g className="christmas-decoration tree-bauble tree-bauble-left">
    <rect x="104" y="49" width="10" height="5" rx="1.5" fill="#c4a059"/>
    <circle cx="109" cy="67" r="14" fill="#752f32" stroke="#d3ad6270"/>
    <path d="M101 62q8-8 15 0" stroke="#d89c895e" strokeWidth="2"/>
    </g>
    <g className="christmas-decoration tree-bauble tree-bauble-right">
    <rect x="307" y="66" width="10" height="5" rx="1.5" fill="#c4a059"/>
    <circle cx="312" cy="84" r="13" fill="url(#festive-gold)"/>
    <path d="M304 80q7-8 15 0" stroke="#fff0be" strokeOpacity=".6"/>
    </g>
    <path className="christmas-decoration tree-topper" d="m226 24 5 11 12 2-9 8 2 12-10-6-11 6 2-12-9-8 12-2Z" fill="url(#festive-gold)"/>
    <path d="m226 58-38 48h19l-43 44h28l-47 54h162l-47-54h28l-43-44h19Z" fill="url(#festive-tree)" stroke="url(#festive-gold)" strokeWidth="1.3"/>
    <path d="M198 102q24 17 52 7m-64 28q41 23 79 12m-97 35q58 26 114 2" stroke="#d6b968" strokeWidth="2" strokeDasharray="1 8" strokeLinecap="round"/>
    <path d="m204 97 23-28 24 30m-55 43 32-26 34 28m-75 43 42-29 46 30" stroke="#78916a" strokeOpacity=".2"/>
    {[[214,106],[245,137],[197,166],[255,185],[227,161],[275,196]].map(([x,y],i)=><g key={i}><path d={`M${x} ${y-8}v5`} stroke="#c9ad6e"/><circle cx={x} cy={y} r={i%2?5:4} fill={i%2?'#a74a43':'url(#festive-gold)'} stroke="#e9c98a" strokeOpacity=".35"/></g>)}
    {[[219,89],[209,129],[250,157],[185,189],[265,183]].map(([x,y],i)=><g className="christmas-decoration tree-light" key={i} style={{animationDelay:`${i*.6}s`}}><circle cx={x} cy={y} r="6" fill="#f5d78b14"/><circle cx={x} cy={y} r="1.7" fill="#ffe6a4"/></g>)}
    <path d="M222 204v21h9v-21" fill="#a38950"/>
    <ellipse cx="225" cy="243" rx="102" ry="7" fill="#0c12144f"/>
    <rect x="149" y="218" width="43" height="26" rx="2" fill="#853c3c" stroke="#b46f594f"/><path d="M169 218v26M149 225h43" stroke="#d7b975" strokeWidth="4"/>
    <path d="M170 218c-22-4-15-19-7-12l7 12c17-20 23-5 0 0Z" stroke="#e4c688" strokeWidth="2"/>
    <rect x="250" y="224" width="39" height="20" rx="2" fill="#c4a35b"/><path d="M266 224v20M250 229h39" stroke="#f1dcab" strokeWidth="3"/>
    <path d="M267 223c-18-3-13-16-6-9l6 9c14-17 20-5 0 0Z" stroke="#e4c688" strokeWidth="2"/>
    <rect x="203" y="228" width="30" height="16" rx="2" fill="#e0c58a"/><path d="M219 228v16" stroke="#86602e" strokeWidth="3"/>
    <path d="M72 146v12m-6-6h12M322 152v12m-6-6h12M149 113v8m-4-4h8" stroke="#d8b46c" strokeOpacity=".7"/>
    <circle cx="90" cy="205" r="2" fill="#d8b46c"/><circle cx="300" cy="218" r="1.5" fill="#d8b46c"/>
  </svg>;
}
