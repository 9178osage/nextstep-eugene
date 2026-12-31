// The admin CSP hashes this exact pre-paint script. Keep its source in one place.
export const applyPreferences = `(function(){try{
  var p=JSON.parse(localStorage.getItem('nse:prefs')||'{}'),d=document.documentElement;
  if(p.largeText===true)d.setAttribute('data-text','large');
  if(p.highContrast===true)d.setAttribute('data-contrast','high');
}catch(e){}})();`;
