// The Costwell logo, shown full screen for a moment the first time someone opens the
// site in a browser tab. Pure CSS fade, so pages never wait on it; click to skip.
// Printed pages skip it.
const SKIP_SCRIPT = `try{var p=location.pathname;if(sessionStorage.getItem("bw-splash")||/\\/print$/.test(p)||/^\\/i\\//.test(p)){document.documentElement.classList.add("no-splash")}else{sessionStorage.setItem("bw-splash","1")}document.addEventListener("click",function(e){var s=document.getElementById("splash");if(s&&s.contains(e.target))s.style.display="none"})}catch(e){}`;

export function Splash() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: SKIP_SCRIPT }} />
      <div id="splash" className="splash" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/costwell-logo.png" alt="" width={489} height={144} />
      </div>
    </>
  );
}
