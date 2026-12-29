/* ============================================================
   AgriSky Nong Xiangzhi — shared and interactive site-wide
   MegaMenu, mobile version menu, smooth scrolling of article directory, year, progress bar
   ============================================================ */
(function(){
  'use strict';

  /* End of page year */
  var y = document.getElementById('yr');
  if(y) y.textContent = new Date().getFullYear();

  /* ---- Header MegaMenu: hover preview + click to fix (it will not close when the mouse moves away after clicking) ---- */
  var navItems = Array.prototype.slice.call(document.querySelectorAll('.nav-item'));
  var pinned = null; // Record the column "clicked and pinned"
  function closeOthers(exclude){
    navItems.forEach(function(x){ if(x !== exclude) x.classList.remove('open'); });
  }
  function closeAll(){ navItems.forEach(function(x){ x.classList.remove('open'); }); }
  navItems.forEach(function(it){
    var link = it.querySelector(':scope > a');
    // hover: only for temporary preview; if another column has been "click-fixed", it will not be cut away due to hover
    it.addEventListener('mouseenter', function(){
      if(pinned && pinned !== it) return;
      closeOthers(it); it.classList.add('open');
    });
    it.addEventListener('mouseleave', function(){
      if(pinned === it) return; // Fixed: does not collapse when the mouse moves away
      it.classList.remove('open');
    });
    if(link){
      link.addEventListener('click', function(e){
        // Pure anchor point (no submenu) jumps as usual; if there is a submenu, click to switch and "fix"
        if(it.querySelector('.mega')){
          e.preventDefault();
          e.stopPropagation();
          var wasOpen = it.classList.contains('open') && pinned === it;
          closeOthers(it);
          if(wasOpen){
            it.classList.remove('open'); pinned = null; // Click again to close
          } else {
            it.classList.add('open'); pinned = it; // Click to open and pin
          }
        }
      });
    }
  });
  // Click anywhere outside the menu: collapse all and unpin
  document.addEventListener('click', function(e){
    if(!e.target.closest('.nav-item')){ closeAll(); pinned = null; }
  });
  // Press Esc to also close
  document.addEventListener('keydown', function(e){
    if(e.key === 'Escape'){ closeAll(); pinned = null; }
  });

  /* ---- Mobile version of Drawer ---- */
  var drawer = document.getElementById('drawer');
  var hamburger = document.getElementById('hamburger');
  if(drawer && hamburger){
    function setDrawer(open){
      drawer.classList.toggle('open', open);
      drawer.setAttribute('aria-hidden', open ? 'false' : 'true');
      hamburger.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    hamburger.addEventListener('click', function(e){
      e.stopPropagation();
      setDrawer(!drawer.classList.contains('open'));
    });
    drawer.querySelectorAll('[data-close]').forEach(function(el){
      el.addEventListener('click', function(){ setDrawer(false); });
    });
    drawer.querySelectorAll('.dl a').forEach(function(a){
      a.addEventListener('click', function(){ setDrawer(false); });
    });
  }

  /* ---- Mobile version of Drawer: The seven pillars are foldable (collapsed by default, and the current category is automatically expanded) ---- */
  if(drawer){
    var curFile = (location.pathname.split('/').pop() || 'index.html');
    try{ curFile = decodeURIComponent(curFile); }catch(err){}
    Array.prototype.forEach.call(drawer.querySelectorAll('.dl > li'), function(li){
      var sub = li.querySelector(':scope > ul.sub');
      if(!sub) return;
      var head = li.querySelector(':scope > a');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dg-tog';
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-label', (head ? head.textContent.replace('▾','').trim() : 'Category') + ': Expand sub-items');
      li.classList.add('grp', 'closed');
      li.insertBefore(btn, sub);
      function setOpen(open){
        li.classList.toggle('closed', !open);
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      }
      var here = !!(head && head.getAttribute('href') === curFile);
      Array.prototype.forEach.call(sub.querySelectorAll('a'), function(a){
        var h = (a.getAttribute('href') || '').split('#')[0];
        if(h === curFile) here = true;
      });
      // When the series page (such as tech-uav-flight) is not in the drawer list, use the file name prefix to return to the category it belongs to.
      if(!here && head){
        var headKey = (head.getAttribute('href') || '').split('/').pop().replace('.html','');
        var curKey = curFile.replace('.html','');
        if(headKey && headKey !== 'index' && curKey !== 'index' && curKey.indexOf(headKey) === 0) here = true;
      }
      if(here) setOpen(true);
      btn.addEventListener('click', function(e){
        e.preventDefault();
        e.stopPropagation();
        setOpen(li.classList.contains('closed'));
      });
    });
  }

  /* ---- Table of contents within the article: smooth scrolling + reading progress highlighting ---- */
  var toc = document.querySelector('.toc ol');
  if(toc){
    var tocLinks = Array.prototype.slice.call(toc.querySelectorAll('a'));
    var secs = tocLinks.map(function(a){
      var id = a.getAttribute('href');
      return id ? document.getElementById(id.slice(1)) : null;
    });
    function highlight(){
      var pos = window.scrollY + 90;
      var current = -1;
      secs.forEach(function(s,i){
        if(s && s.offsetTop <= pos) current = i;
      });
      tocLinks.forEach(function(a,i){
        a.style.fontWeight = (i === current) ? '700' : '';
        a.style.color = (i === current) ? 'var(--green-700)' : '';
      });
    }
    window.addEventListener('scroll', highlight, {passive:true});
    highlight();
  }

  /* ---- Top reading progress bar ---- */
  var bar = document.getElementById('progress');
  if(bar){
    function upd(){
      var h = document.documentElement.scrollHeight - window.innerHeight;
      var pct = h > 0 ? (window.scrollY / h) * 100 : 0;
      bar.style.width = pct + '%';
    }
    window.addEventListener('scroll', upd, {passive:true});
    upd();
  }

  /* ---- Smooth anchor scrolling (does not interfere with normal links) ---- */
  document.addEventListener('click', function(e){
    var a = e.target.closest('a[href^=\"#\"]');
    if(!a) return;
    var id = a.getAttribute('href');
    if(id === '#' || id.length < 2) return;
    var el = document.getElementById(id.slice(1));
    if(el){
      e.preventDefault();
      var top = el.getBoundingClientRect().top + window.scrollY - (document.getElementById('siteHeader') ? 78 : 0);
      window.scrollTo({ top: top, behavior: 'smooth' });
      history.replaceState(null,'','#'+id.slice(1));
    }
  });

  /* ---- Contact form: handed to lead.js to send or prompt according to settings ---- */
  var cf = document.getElementById('contactForm');
  if(cf){
    cf.addEventListener('submit', function(e){
      e.preventDefault();
      if(window.LipoLead && typeof window.LipoLead.submit === 'function'){
        window.LipoLead.submit(cf);
        return;
      }
      var note = cf.querySelector('.form-note');
      if(note){
        note.textContent = 'Online receipt has not been activated yet, please use LINE or phone in the lower right corner to contact us. ';
        note.style.color = 'var(--amber-700)';
        note.style.fontWeight = '600';
      }
    });
  }



})();

(function(){
  var INDEX = [];
  fetch('/search-index.json', {cache:'force-cache'})
    .then(function(r){ return r.json(); })
    .then(function(d){ INDEX = d; })
    .catch(function(){});
  document.addEventListener('input', function(e){
    var inp = e.target;
    if(!inp || !inp.classList || !inp.classList.contains('search-input')) return;
    var wrap = inp.closest('.search-wrap');
    if(!wrap) return;
    var box = wrap.querySelector('.search-results');
    var q = inp.value.trim();
    if(!q || !INDEX.length){ box.hidden = true; return; }
    var terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    var out = INDEX.filter(function(it){
      var hay = (it.title + ' ' + it.cat + ' ' + it.lead + ' ' + it.body).toLowerCase();
      return terms.every(function(t){ return hay.indexOf(t) >= 0; });
    }).slice(0, 8);
    if(!out.length){
      box.innerHTML = '<div class=\"sr-empty\">No matching content found, try shorter keywords</div>';
      box.hidden = false;
      return;
    }
    var html = out.map(function(it){
      return '<a class=\"sr-item\" href=\"' + it.url + '\"><b></b></a>';
    }).join('');
    box.innerHTML = html;
    var items = box.querySelectorAll('.sr-item');
    out.forEach(function(it, i){
      items[i].querySelector('b').textContent = it.title;
      var sp = document.createElement('span');
      sp.textContent = it.cat + ' · ' + it.lead;
      items[i].appendChild(sp);
    });
    box.hidden = false;
  });
  document.addEventListener('click', function(e){
    if(e.target && e.target.closest && e.target.closest('.search-wrap')) return;
    var boxes = document.querySelectorAll('.search-results');
    for(var i=0;i<boxes.length;i++) boxes[i].hidden = true;
  });
  document.addEventListener('keydown', function(e){
    if(e.key === 'Escape'){
      var boxes = document.querySelectorAll('.search-results');
      for(var i=0;i<boxes.length;i++) boxes[i].hidden = true;
    }
  });
})();

(function(){
  // The accordion only expands and does not collapse (it will remain expanded when clicked again)
  document.querySelectorAll('.acc').forEach(function(box){
    box.querySelectorAll('.acc-head').forEach(function(btn){
      btn.addEventListener('click', function(){
        var item = btn.closest('.acc-item');
        item.classList.add('open');
        btn.setAttribute('aria-expanded', 'true');
      });
    });
  });
  // Card folding (details) also only expands but does not collapse
  document.querySelectorAll('.bl-card').forEach(function(card){
    var sum = card.querySelector('summary');
    if(!sum) return;
    sum.addEventListener('click', function(e){
      // Click the link (thumbnail/title) in the card to jump to the page normally and cannot be blocked by "only expand but not collapse"
      if(e.target && e.target.closest && e.target.closest('a')) return;
      if(card.open) e.preventDefault();
    });
  });
})();

(function(){
  function initBlogFilter(){
    var sel = document.getElementById('blogFilter');
    if(!sel || sel.getAttribute('data-bound') === '1') return;
    sel.setAttribute('data-bound', '1');
    sel.addEventListener('change', function(){
      var v = sel.value;
      document.querySelectorAll('#blogList .acc-item').forEach(function(it){
        it.style.display = (v === 'all' || it.getAttribute('data-cat') === v) ? '' : 'none';
      });
    });
  }
  if(document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', initBlogFilter);
  } else {
    initBlogFilter();
  }
})();
