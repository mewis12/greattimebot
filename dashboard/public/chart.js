'use strict';

const graph = document.querySelector('.graph');
const chart = graph.querySelector('.chart');
const days = document.querySelector('#days');
const kpis = [...document.querySelectorAll('[data-series]:enabled')];
const date = new Intl.DateTimeFormat('ru-RU',{day:'numeric', month:'short', timeZone:'UTC'});
const fmt = n => n.toLocaleString('ru-RU');
const dayLabel = index => date.format(Number(graph.dataset.start) + index*86400000);
let selected = kpis[0];

const hour = new Date().getHours();
document.querySelector('#greeting').textContent = hour<5 ? 'Доброй ночи' : hour<12 ? 'Доброе утро' : hour<18 ? 'Добрый день' : 'Добрый вечер';

function line(values, w, h, max){
  const step = w/(values.length-1);
  const y = i => h*(1-values[i]/max);
  return values.map((v,i)=>{
    const x = step*i;
    return i ? 'C'+(x-step*.58)+' '+y(i-1)+' '+(x-step*.42)+' '+y(i)+' '+x+' '+y(i) : 'M0 '+y(0);
  }).join(' ');
}

function draw(){
  if(!selected){
    chart.textContent='Статистика временно недоступна.';
    days.disabled=true;
    return;
  }
  const count = Number(days.value);
  for (const card of kpis){
    const sample = card.dataset.series.split(',').map(Number).slice(-count);
    card.classList.toggle('chosen',card===selected);
    card.setAttribute('aria-pressed',String(card===selected));
    card.querySelector('.amount').textContent = fmt(sample.reduce((a,b)=>a+b,0));
    card.querySelector('small').textContent = 'За '+count+' дней';
    const spark = line(sample,89,29,Math.max(1,...sample));
    card.querySelector('svg').innerHTML = '<path fill="none" stroke="currentColor" stroke-width="2" d="'+spark+'"/>';
  }
  const values = selected.dataset.series.split(',').map(Number).slice(-count);
  const max = Math.max(1,Math.ceil(Math.max(...values)/4))*4;
  graph.querySelector('.legend b').textContent = selected.dataset.label;
  graph.querySelector('.legend span').textContent = dayLabel(30-count)+' – '+dayLabel(29)+' · UTC';
  const d = line(values,700,160,max);
  chart.innerHTML=[0,1,2,3,4].map(i=>'<div class="gridline" style="bottom:'+i*25+'%"><span>'+fmt(i*max/4)+'</span></div>').join('')+
    '<svg class="curve" aria-hidden="true" viewBox="0 0 700 160" preserveAspectRatio="none">'+
    '<defs><linearGradient id="wash" x1="0%" y1="0%" x2="0%" y2="100%"><stop stop-color="var(--plot)" stop-opacity=".34"/><stop offset="100%" stop-color="var(--plot)" stop-opacity=".01"/></linearGradient></defs>'+
    '<path d="'+d+' V160 H0Z" fill="url(#wash)"/><path d="'+d+'" fill="none" stroke="var(--plot)" stroke-width="2.8" vector-effect="non-scaling-stroke"/></svg>';
  values.forEach((v,i)=>{
    const point = document.createElement('button');
    point.className='point';
    const x = 100*i/(count-1);
    point.style.cssText='--x:'+x+'%;--y:'+100*v/max+'%;--w:'+96/count+'%;--off:'+(x<20?-10:x>80?-90:-50)+'%';
    const label=dayLabel(30-count+i);
    point.setAttribute('aria-label',label+' · '+fmt(v));
    point.innerHTML='<i></i><b>'+label+' · '+fmt(v)+'</b>'+(i%Math.ceil(count/7)===0?'<span>'+label.split(' ')[0]+'</span>':'');
    chart.append(point);
  });
}
days.addEventListener('change',draw);
kpis.forEach(card=>card.addEventListener('click',()=>{selected=card;draw()}));
draw();
