import React from 'react';
import {ChristmasSnow, ChristmasTree} from './ChristmasAtmosphere.jsx';

function Gift({className=''}) {
  return <div className={`scene-gift ${className}`}><div className="gift-shadow"/><div className="christmas-decoration gift-cube">{['front','back','left','right','top','bottom'].map(face=><span key={face} className={`gift-face gift-${face}`}/>)}</div></div>;
}

export function ChristmasScene({className=''}) {
  return <div className={`holiday-art christmas-scene ${className}`} aria-hidden="true">
    <div className="scene-aura"/>
    <div className="christmas-decoration scene-bauble scene-bauble-gold"/>
    <div className="christmas-decoration scene-bauble scene-bauble-red"/>
    <div className="christmas-decoration scene-globe">
      <div className="globe-glass"><div className="christmas-decoration globe-inner"><ChristmasTree className="scene-tree"/></div><ChristmasSnow className="globe-snow"/><div className="globe-reflection"/></div>
      <div className="globe-rim"/><div className="globe-pedestal"/><div className="globe-floor"/>
    </div>
    <Gift className="scene-gift-red"/><Gift className="scene-gift-gold"/>
    <span className="christmas-decoration scene-star scene-star-one">✦</span><span className="christmas-decoration scene-star scene-star-two">✦</span>
  </div>;
}
