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
  form.classList.toggle('has-media',attachments.some(({file})=>/^(image|video)\//.test(file.type)));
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
  if(!photos&&(all.length>10||all.some(f=>f.size>64*1024*1024)||all.reduce((sum,f)=>sum+(f.type.startsWith('image/')?0:f.size),0)>maxBytes)){
    error.textContent='혼합 첨부는 사진 한 장당 64MB, 최대 10개, 변환 후 합계 12MB까지 가능합니다.';return;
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

  // Desktop feed thumbnails use each photo's ratio. The shared mobile frame
  // still comes from the first photo, regardless of loading order.
  root.addEventListener('load',event=>{
    const img=event.target;
    if(!img.matches?.('.photo-set img.post-media')||!img.naturalHeight)return;
    const rail=img.closest('.photo-set');
    const ratio=Math.min(1.91,Math.max(3/4,img.naturalWidth/img.naturalHeight));
    img.closest('.photo-open')?.style.setProperty('--thumb-ratio',Math.max(1,ratio));
    if(rail.querySelector('img')!==img)return;
    rail.style.setProperty('--frame-ratio',ratio);
    const width=Math.max(320,Math.min(img.naturalWidth,1080,1080*ratio));
    rail.style.setProperty('--frame-width',width+'px');
  },true);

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
  dialog.innerHTML=`
    <div class="photo-sheet">
      <header>
        <span aria-live="polite"></span>
        <button type="button" aria-label="사진 닫기" autofocus>×</button>
      </header>
      <div class="photo-stage"></div>
      <footer>
        <button type="button" class="photo-handle" aria-label="아래로 끌어 닫기"></button>
        <button type="button" class="photo-prev" aria-label="이전 사진">‹</button>
        <p></p>
        <button type="button" class="photo-next" aria-label="다음 사진">›</button>
      </footer>
    </div>`;
  const sheet=dialog.querySelector('.photo-sheet');
  const stage=dialog.querySelector('.photo-stage');
  const prev=dialog.querySelector('.photo-prev'),next=dialog.querySelector('.photo-next');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const count=dialog.querySelector('header span');
  const caption=dialog.querySelector('footer p');
  prev.hidden=next.hidden=photos.length===1;

  function show(direction=0){
    const photo=photos[index],image=new Image();
    image.alt=photo.alt;
    image.draggable=false;
    function fit(source){
      if(source.naturalHeight)image.style.setProperty('--photo-ratio',source.naturalWidth/source.naturalHeight);
    }
    fit(photo);
    image.onload=()=>fit(image);
    image.src=photo.currentSrc||photo.src;
    stage.replaceChildren(image);
    // Keep the preview visible while the private original is loading.
    if(photo.dataset.original&&new URL(photo.dataset.original,document.baseURI).href!==image.src){
      const full=new Image();
      full.onload=()=>{
        if(image.parentNode===stage)image.src=full.src;
      };
      full.src=photo.dataset.original;
    }
    count.textContent=(index+1)+' / '+photos.length;
    caption.textContent=photo.alt;
    prev.disabled=index===0;
    next.disabled=index===photos.length-1;
    if(direction&&!reduced.matches){
      stage.animate([{transform:'translateX('+direction*36+'px)',opacity:.55},{transform:'none',opacity:1}],
        {duration:200,easing:'cubic-bezier(.2,.75,.25,1)'});
    }
  }
  function move(direction){
    const target=index+direction;
    if(target<0||target>=photos.length)return;
    index=target;
    show(direction);
  }
  prev.onclick=()=>move(-1);
  next.onclick=()=>move(1);
  dialog.onkeydown=event=>{
    if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
      event.preventDefault();
      move(event.key==='ArrowLeft'?-1:1);
    }
  };

  // Accumulate small trackpad deltas and ignore momentum after a step.
  let distance=0,lastWheel=-Infinity,lastStep=-Infinity,sign=0;
  dialog.addEventListener('wheel',event=>{
    if(event.ctrlKey||event.metaKey)return;
    event.preventDefault();
    const delta=Math.abs(event.deltaX)>Math.abs(event.deltaY)?event.deltaX:event.deltaY;
    if(!delta||photos.length===1)return;
    const now=event.timeStamp,dir=Math.sign(delta);
    const fresh=dir!==sign||now-lastWheel>115;
    lastWheel=now;
    if(fresh){sign=dir;distance=0;lastStep=-Infinity;}
    if(now-lastStep<210||(!fresh&&Math.abs(delta)<10&&lastStep!==-Infinity))return;
    distance+=Math.abs(delta)*(event.deltaMode===1?16:event.deltaMode===2?stage.clientHeight:1);
    if(distance<28)return;
    distance=0;lastStep=now;
    move(dir);
  },{passive:false});

  let drag=null,ignoreTap=false,closing=false;
  function dismiss(){
    if(closing)return;
    closing=true;
    if(reduced.matches){dialog.close();return;}
    const effect=sheet.animate([
      {transform:sheet.style.transform||'none',opacity:1},
      {transform:'translateY(100%)',opacity:0}
    ],{duration:210,easing:'cubic-bezier(.4,0,1,1)',fill:'forwards'});
    effect.onfinish=()=>dialog.close();
  }
  function resetDrag(){
    drag=null;
    const element=sheet.style.transform?sheet:stage;
    const transform=element.style.transform;
    element.style.removeProperty('transform');
    if(transform&&!reduced.matches)element.animate([{transform},{transform:'none'}],{duration:155,easing:'ease-out'});
  }
  dialog.onpointerdown=event=>{
    if(!event.isPrimary){ignoreTap=true;resetDrag();return;}
    ignoreTap=false;
    if(event.button!==0||closing||event.target.closest('button:not(.photo-handle)'))return;
    drag={id:event.pointerId,x:event.clientX,y:event.clientY,bar:!!event.target.closest('footer'),axis:null};
  };
  dialog.onpointermove=event=>{
    if(!drag||drag.id!==event.pointerId)return;
    const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
    if(!drag.axis){
      if(Math.max(Math.abs(dx),Math.abs(dy))<6)return;
      ignoreTap=true;
      drag.axis=drag.bar||Math.abs(dy)>Math.abs(dx)?'y':'x';
      dialog.setPointerCapture(event.pointerId);
    }
    if(drag.axis==='y')sheet.style.transform='translateY('+Math.max(0,dy)+'px)';
    else if(photos.length>1)stage.style.transform='translateX('+dx*.65+'px)';
  };
  dialog.onpointerup=event=>{
    if(!drag||drag.id!==event.pointerId)return;
    const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
    if(drag.axis==='y'&&dy>=(drag.bar?32:75)){
      drag=null;dismiss();return;
    }
    if(drag.axis==='x'&&Math.abs(dx)>=38){
      drag=null;stage.style.removeProperty('transform');move(dx<0?1:-1);
    }else resetDrag();
  };
  dialog.onpointercancel=event=>{
    if(event.pointerId===drag?.id)resetDrag();
  };
  dialog.onlostpointercapture=event=>{
    // Touch initially captures the image or handle. Its release bubbles when the dialog takes over.
    if(event.target===dialog&&event.pointerId===drag?.id)resetDrag();
  };
  dialog.onclick=event=>{
    if(ignoreTap&&event.detail){ignoreTap=false;return;}
    if(event.target.closest('img,.photo-prev,.photo-next'))return;
    dismiss();
  };
  dialog.onclose=()=>{
    dialog.remove();
    if(control.isConnected)control.focus({preventScroll:true});
  };
  document.getElementById('app').append(dialog);
  show();
  dialog.showModal();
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
