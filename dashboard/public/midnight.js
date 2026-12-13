'use strict';

const $ = selector => document.querySelector(selector);
const all = selector => Array.from(document.querySelectorAll(selector));
const narrow = matchMedia('(max-width: 1000px)');
function menu(open){
  document.body.classList.toggle('opened', open);
  $('#navigation').inert = narrow.matches && !open;
  $('[data-menu]').setAttribute('aria-expanded',String(open));
  if(open) $('.shut').focus();
}
function openDialog(id){
  menu(false);
  const el=document.getElementById(id);
  if(el && !el.open) el.showModal();
}
if ($('#navigation')) {
  menu(false);
  narrow.addEventListener('change',()=>menu(false));
  $('[data-menu]').addEventListener('click',()=>menu(true));
  all('[data-close-menu],aside a').forEach(node=>node.addEventListener('click',()=>menu(false)));
  all('[data-open]').forEach(node=>node.addEventListener('click',()=>openDialog(node.dataset.open)));
  all('[data-close],dialog a').forEach(node=>node.addEventListener('click',()=>node.closest('dialog').close()));
  document.addEventListener('keydown', e=>{
    if (e.key==='Escape') menu(false);
    if ((e.ctrlKey || e.metaKey) && e.code==='KeyK' && !$('dialog[open]')){
      e.preventDefault();
      openDialog('jump');
    }
  });
  $('#q').addEventListener('input',e=>{
    const term=e.target.value.trim().toLowerCase();
    for(const link of all('#jump a')) link.hidden=!link.textContent.toLowerCase().includes(term);
    $('#jump p').hidden=!!$('#jump a:not([hidden])');
  });
  if($('#events')){
    $('#events').addEventListener('close',()=>{
      if(location.hash==='#events') history.replaceState(null,'',location.pathname+location.search);
      currentNav();
    });
  }
  window.addEventListener('hashchange',route);
  route();
}

function currentNav(){
  const url=location.pathname.replace(/\/$/,'');
  const hash=location.hash || ($('#modules')?'#modules':'');
  for(const a of all('nav a')){
    const match=a.pathname===url && a.hash===hash;
    a.classList.toggle('current',match);
    if(match) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
}
function route(){
  const key=location.hash.slice(1);
  currentNav();
  if($('#events')){
    if(key==='events') openDialog('events');
    else if($('#events').open) $('#events').close();
  }
  if(!$('#modules'))return;
  const panel=all('[data-panel]').find(node=>node.dataset.panel===key);
  for(const item of all('[data-panel]')) item.hidden=item!==panel;
  $('#modules').hidden=!!panel;
  $('.back').hidden=!panel;
  const label=panel && all('.module-card').find(a=>a.hash===location.hash)?.querySelector('strong');
  $('[data-page]').textContent=key==='anticrash'?'Безопасность':label?.textContent || 'Управление сервером';
  window.scrollTo(0,0);
}

if ($('#modules')){
  const select=(nodes,node)=>nodes.forEach(item=>{
    item.classList.toggle('on',item===node);
    item.setAttribute('aria-pressed',String(item===node));
  });
  function filter(){
    const term=$('#filter').value.toLowerCase().trim();
    const group=$('[data-group-filter].on').dataset.groupFilter;
    for(const card of all('[data-category]')){
      card.hidden=(group!=='Все'&&card.dataset.category!==group)||!card.textContent.toLowerCase().includes(term);
    }
    $('#no-modules').hidden=!!$('[data-category]:not([hidden])');
  }
  $('#filter').addEventListener('input',filter);
  const groups=all('[data-group-filter]');
  groups.forEach(node=>node.addEventListener('click',()=>{select(groups,node);filter()}));
  all('[data-add]').forEach(btn=>btn.addEventListener('click',()=>{
    const container=all('[data-dyn]').find(node=>node.dataset.dyn===btn.dataset.add);
    const last=container?.querySelectorAll('.dyn-row');
    if (!last?.length) return;
    const clone=last[last.length-1].cloneNode(true);
    clone.querySelectorAll('input,textarea').forEach(input=>{input.value=''});
    container.append(clone);
    clone.querySelector('input,textarea')?.focus();
  }));

  const tabs=all('[data-tab]');
  function choose(node){
    select(tabs,node);
    for(const list of all('[data-rules]')) list.hidden=list.dataset.rules!==node.dataset.tab;
  }
  tabs.forEach(node=>node.addEventListener('click',()=>choose(node)));
  choose(tabs[0]);
  all('[data-expand]').forEach(button=>button.addEventListener('click',()=>{
    const section=document.getElementById(button.dataset.expand);
    section.open=true;
    section.scrollIntoView({block:'start'});
    section.querySelector('summary').focus({preventScroll:true});
  }));
  const dailyPreviewButton=document.querySelector('[data-daily-preview]');
  const dailyPreview=document.querySelector('[data-daily-preview-box]');
  if(dailyPreviewButton&&dailyPreview){
    const minInput=document.querySelector('[name=dailyMinXp]');
    const maxInput=document.querySelector('[name=dailyMaxXp]');
    const intervalInput=document.querySelector('[name=dailyCooldownHours]');
    const updateDailyPreview=()=>{
      const max=maxInput?.value||'1500';
      const min=minInput?.value||'500';
      const interval=intervalInput?.value||'24';
      dailyPreview.querySelector('[data-daily-range]').textContent=`+${min}–${max} XP`;
      dailyPreview.querySelector('small').textContent=`🕒 Следующая награда: через ${interval} часа`;
    };
    dailyPreviewButton.addEventListener('click',()=>{updateDailyPreview();dailyPreview.hidden=!dailyPreview.hidden;});
    [minInput,maxInput,intervalInput].filter(Boolean).forEach(input=>input.addEventListener('input',updateDailyPreview));
  }
  const master=$('[name=anticrash_enabled]');
  function preview(){
    const count=all('[data-rules] input:checked').length;
    $('#ac-count').textContent=master.checked?count:0;
    $('#ac-status').textContent=master.checked?'Защита включена':'Защита выключена';
    $('#ac-symbol').setAttribute('d',master.checked?'M41 56L55 70L82 42':'M60 39V61 M60 73V74');
  }
  $('#ac-form').addEventListener('change',preview);
  $('#ac-form').addEventListener('submit',e=>{
    if(master.defaultChecked&&!master.checked&&!confirm('Отключить Anti-Crash и сохранить настройки этого сервера?')) e.preventDefault();
  });
  if($('#toast'))setTimeout(()=>$('#toast').classList.remove('show'),3500);
}
