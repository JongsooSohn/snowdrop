import {photoPreview} from './albums.js';
import {esc,replyRow,feedPost} from './views.js';
import {read,page} from './cache.js';

const maxBytes=12*1024*1024;
let attachments=[];

export function clearAttachments(){
  for(const item of attachments) if(item.url) URL.revokeObjectURL(item.url);
  attachments=[];
}
export const selectedFiles=()=>attachments.map(item=>item.file);

function paintAttachments(form){
  for(const item of attachments.slice(0,6)){
    if(!item.loading&&item.file.type.startsWith('image/')){
      item.loading=true;
      void photoPreview(item.file).then(blob=>{
        if(blob&&attachments.includes(item)&&form.isConnected){
          item.url=URL.createObjectURL(blob);paintAttachments(form);
        }
      });
    }
  }
  form.querySelector('.upload-preview').innerHTML=attachments.map(({file,url},i)=>
    `<li>${url&&i<6?`<img src="${url}" alt="">`:`<span>${file.type.startsWith('image/')?'사진':file.type.startsWith('video/')?'동영상':'파일'}</span>`}<button type="button" data-action="remove-file" data-value="${i}" aria-label="${esc(file.name)} 제외">×</button><small>${esc(file.name)}</small></li>`).join('');
}
export function addFiles(input){
  const picker=input.dataset.picker;
  const visualTypes={'jpg':'image/jpeg','jpeg':'image/jpeg','png':'image/png','webp':'image/webp','gif':'image/gif','mp4':'video/mp4','webm':'video/webm'};
  const incoming=Array.from(input.files,file=>{
    const type=file.type||visualTypes[file.name.split('.').pop().toLowerCase()];
    const mime=Object.values(visualTypes).includes(type)?type:'application/octet-stream';
    return file.type===mime?file:new File([file],file.name,{type:mime});
  });
  input.value='';
  const all=selectedFiles().concat(incoming);
  const error=input.form.querySelector('.compose-error');
  const photos=all.every(file=>file.type.startsWith('image/'));
  if(photos&&(all.length>100||all.some(file=>file.size>64*1024*1024))){
    error.textContent='사진은 한 번에 최대 100장, 한 장당 64MB까지 선택할 수 있습니다.';return;
  }
  if(!photos&&(all.length>10 || all.reduce((sum,f)=>sum+f.size,0)>maxBytes)){
    error.textContent='첨부는 최대 10개, 합계 12MB까지 선택할 수 있습니다.';return;
  }
  if(incoming.some(f=>!f.size)){error.textContent='빈 파일은 첨부할 수 없습니다.';return;}
  if(picker==='visual'&&incoming.some(f=>f.type==='application/octet-stream')){error.textContent='이 형식은 파일 메뉴에서 첨부해 주세요.';return;}
  error.textContent='';
  attachments.push(...incoming.map(file=>({file,url:null})));
  paintAttachments(input.form);
}
export function removeFile(control){
  const [item]=attachments.splice(Number(control.dataset.value),1);
  if(item?.url) URL.revokeObjectURL(item.url);
  paintAttachments(control.form);
}

// Track horizontal drags on the scrolling album. Vertical gestures and pinch zoom stay with the browser.
export function bindAlbumGestures(root){
  let drag=null;
  let suppressClick=null;

  function endDrag(event){
    if(!drag || event.pointerId!==drag.id)return;
    const {rail,active,startX,startLeft}=drag;
    drag=null;
    if(!active)return;
    const max=rail.scrollWidth-rail.clientWidth;
    const left=rail.getBoundingClientRect().left+rail.clientLeft;
    const stops=Array.from(rail.children,item=>Math.min(max,Math.max(0,item.getBoundingClientRect().left-left+rail.scrollLeft)));
    const nearest=value=>stops.reduce((best,n,i)=>Math.abs(n-value)<Math.abs(stops[best]-value)?i:best,0);
    const from=nearest(startLeft);
    let to=nearest(rail.scrollLeft);
    const dx=event.clientX-startX;
    if(event.type==='pointerup' && Math.abs(dx)>=28 && to===from){
      to=Math.max(0,Math.min(stops.length-1,from-Math.sign(dx)));
    }
    rail.classList.remove('is-dragging');
    if(rail.hasPointerCapture(event.pointerId))rail.releasePointerCapture(event.pointerId);
    if(stops.length)rail.scrollTo({left:stops[to],behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    if(event.type==='pointerup')suppressClick=rail;
  }

  root.addEventListener('pointerdown',event=>{
    if(!event.isPrimary){
      if(drag)endDrag({pointerId:drag.id,type:'pointercancel'});
      return;
    }
    suppressClick=null;
    const rail=event.target.closest('.post-album.is-multiple');
    if(!rail || event.button!==0 || event.target.closest('video') || rail.scrollWidth<=rail.clientWidth+1)return;
    drag={rail,id:event.pointerId,startX:event.clientX,startY:event.clientY,startLeft:rail.scrollLeft,active:false};
  });
  root.addEventListener('pointermove',event=>{
    if(!drag || event.pointerId!==drag.id)return;
    const dx=event.clientX-drag.startX,dy=event.clientY-drag.startY;
    if(!drag.active){
      if(Math.max(Math.abs(dx),Math.abs(dy))<7)return;
      if(Math.abs(dx)<=Math.abs(dy)){drag=null;return;}
      drag.active=true;
      drag.rail.classList.add('is-dragging');
      drag.rail.setPointerCapture(event.pointerId);
    }
    if(event.cancelable)event.preventDefault();
    drag.rail.scrollLeft=drag.startLeft-dx;
  });
  window.addEventListener('pointerup',endDrag);
  window.addEventListener('pointercancel',endDrag);
  root.addEventListener('lostpointercapture',event=>{if(event.target===drag?.rail)endDrag(event);});
  root.addEventListener('dragstart',event=>{if(event.target.closest('.post-album.is-multiple'))event.preventDefault();});
  root.addEventListener('click',event=>{
    if(suppressClick && event.detail>0 && suppressClick.contains(event.target)){
      event.preventDefault();event.stopImmediatePropagation();
    }
    suppressClick=null;
  },true);
}

export function openPhoto(control){
  const group=control.closest('.post-album, .gallery');
  const photos=Array.from(group.querySelectorAll('.photo-open img'));
  let index=photos.indexOf(control.querySelector('img'));
  const dialog=document.createElement('dialog');
  dialog.className='photo-viewer';
  dialog.setAttribute('aria-label','사진 크게 보기');
  dialog.innerHTML='<header><span aria-live="polite"></span><button type="button" aria-label="사진 닫기" autofocus>×</button></header><img alt=""><footer><button type="button" aria-label="이전 사진">‹</button><p></p><button type="button" aria-label="다음 사진">›</button></footer>';
  const [close,prev,next]=dialog.querySelectorAll('button');
  function show(){
    const photo=photos[index],image=dialog.querySelector('img');
    image.src=photo.dataset.original||photo.currentSrc||photo.src;image.alt=photo.alt;
    dialog.querySelector('header span').textContent=(index+1)+' / '+photos.length;
    dialog.querySelector('footer p').textContent=photo.alt;
    prev.disabled=index===0;next.disabled=index===photos.length-1;
  }
  function move(offset){index=Math.min(photos.length-1,Math.max(0,index+offset));show();}
  prev.onclick=()=>move(-1);next.onclick=()=>move(1);close.onclick=()=>dialog.close();
  dialog.onkeydown=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();move(e.key==='ArrowLeft'?-1:1);}};
  let touchX,touchY;
  dialog.ontouchstart=e=>{touchX=e.touches[0].clientX;touchY=e.touches[0].clientY;};
  dialog.ontouchend=e=>{const dx=e.changedTouches[0].clientX-touchX,dy=e.changedTouches[0].clientY-touchY;if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(dy)*1.5)move(dx<0?1:-1);};
  dialog.onclose=()=>{dialog.remove();control.focus({preventScroll:true});};
  document.getElementById('app').append(dialog);show();dialog.showModal();
}

async function loadReplies(region,id,before){
  const more=region.querySelector('.older-replies');
  const result=await page('/posts/'+id+'/replies'+(before?'?before='+before:''),{ttl:before?60000:0});
  if(!region.isConnected)return;
  const list=region.querySelector('.comment-list');
  const html=result.items.map(replyRow).join('');
  if(before)list.insertAdjacentHTML('afterbegin',html);else list.innerHTML=html;
  more.hidden=!result.next;more.dataset.before=result.next??'';
  region.dataset.loaded='1';
}

export async function thread(post,open){
  const id=post.id.slice(5),region=post.querySelector('.post-thread');
  region.hidden=!open;
  for(const b of post.querySelectorAll('[data-action="thread"]'))b.setAttribute('aria-expanded',String(open));
  if(open&&!region.dataset.loaded){
    try{await loadReplies(region,id);}catch(e){if(region.isConnected)region.hidden=true;for(const b of post.querySelectorAll('[data-action="thread"]'))b.setAttribute('aria-expanded','false');throw e;}
  }
}
export const olderReplies=b=>loadReplies(b.closest('.post-thread'),b.closest('article').id.slice(5),b.dataset.before);
export async function refreshPost(old,open){
  if(!old?.isConnected)return;
  const post=await read('/posts/'+old.id.slice(5)+'?preview=1');
  if(!old.isConnected)return;
  const next=document.createElement('template');
  next.innerHTML=feedPost(post,{manager:old.dataset.manager==='1'});
  const article=next.content.firstElementChild;
  old.replaceWith(article);
  if(open)await thread(article,true);
  return article;
}
