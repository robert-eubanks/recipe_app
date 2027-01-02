// The "Save to Second Helpings" bookmarklet. Some recipe sites (NYT Cooking)
// refuse requests from servers, so importing by URL fails. The bookmarklet runs
// in the person's own browser on a page they already have open, reads the
// page's schema.org Recipe data, and opens this app's Import screen with it in
// the address's #fragment (which never reaches a server). Nothing is fetched
// from the site; the Import screen sends the data to /api/import/browser and
// shows the usual review form.

export const BROWSER_IMPORT_KEY = 'ld';

// The bookmarklet's source, for this app at `origin`. Kept short and free of
// anything site-specific: it works on any page that publishes a Recipe.
export function buildBookmarklet(origin) {
  const code = `(()=>{
const isR=o=>o&&o['@type']&&[].concat(o['@type']).includes('Recipe');
const find=o=>{if(!o||typeof o!=='object')return null;if(Array.isArray(o)){for(const i of o){const f=find(i);if(f)return f}return null}if(isR(o))return o;return o['@graph']?find(o['@graph']):null};
let r=null;
for(const s of document.querySelectorAll('script[type="application/ld+json"]')){try{r=find(JSON.parse(s.textContent))}catch(e){}if(r)break}
if(!r){alert('Second Helpings: no recipe found on this page.');return}
r=Object.assign({},r);delete r.review;delete r.comment;
const c=document.querySelector('link[rel="canonical"]');
const u=(c&&c.href)||location.href.split('#')[0];
window.open(${JSON.stringify(origin + '/import')}+'#${BROWSER_IMPORT_KEY}='+encodeURIComponent(JSON.stringify({url:u,recipe:r})),'_blank');
})()`;
  return `javascript:${encodeURIComponent(code.replace(/\n/g, ''))}`;
}

// The recipe data a bookmarklet put in this page's address, if any:
// { url, recipe }, or { error } if it was there but unreadable. Null if none.
export function readBrowserImport(hash = window.location.hash) {
  const prefix = `#${BROWSER_IMPORT_KEY}=`;
  if (!hash.startsWith(prefix)) return null;
  try {
    const data = JSON.parse(decodeURIComponent(hash.slice(prefix.length)));
    if (!data || typeof data !== 'object' || !data.recipe) return { error: true };
    return { url: typeof data.url === 'string' ? data.url : '', recipe: data.recipe };
  } catch {
    return { error: true };
  }
}

// Removes the data from the address (it can be large), keeping the page.
export function clearBrowserImport() {
  const { pathname, search } = window.location;
  window.history.replaceState(window.history.state, '', pathname + search);
}
