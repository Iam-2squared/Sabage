// Independent of the versioned app bundle; do not loop reloads or clear login cookies.
(() => {
  const app=document.getElementById('app'),panel=document.getElementById('load-recovery'),link=document.getElementById('load-retry');
  if(!app||!panel||!link)return;
  const check=()=>{panel.hidden=!app.classList.contains('auth-pending');};
  const timer=setTimeout(check,12000);
  const observer=new MutationObserver(()=>{
    if(!app.classList.contains('auth-pending')){clearTimeout(timer);panel.hidden=true;observer.disconnect();}
  });
  observer.observe(app,{attributes:true,attributeFilter:['class']});
  link.addEventListener('click',event=>{
    event.preventDefault();
    const url=new URL(location.href);url.searchParams.set('refresh',String(Date.now()));location.replace(url.href);
  });
})();
