"use strict";

function avatarMarkup(photo) {
  return photo ? '<img alt="" src="data:image/jpeg;base64,'+photo+'">' : uiIcon("person");
}

function updateAvatar() {
  $("#account-link i").innerHTML = avatarMarkup(authState.user.photo);
  $("#account-name").textContent = authState.user.name;
}

async function squarePhoto(file) {
  if(!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size>5*1024*1024)
    throw new Error("Choose a JPG, PNG or WebP image up to 5 MB.");
  const image = await createImageBitmap(file);
  const size = Math.min(image.width,image.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0,0,256,256);
  ctx.drawImage(image,(image.width-size)/2,(image.height-size)/2,size,size,0,0,256,256);
  image.close();
  return canvas.toDataURL("image/jpeg",.88).split(",")[1];
}

async function viewProfilePhoto(file,thumbnail) {
  const viewer = document.createElement("dialog");
  viewer.id = "photo-viewer";
  viewer.setAttribute("aria-label","Profile photo");
  viewer.innerHTML = `
    <button type="button" class="viewer-close" aria-label="Close photo">&times;</button>
    <div class="viewer-scroll">
      <button type="button" class="viewer-image" aria-label="Zoom in" hidden>
        <img alt="Profile photo">
      </button>
    </div>
    <p role="status">Loading photo...</p>`;
  document.body.append(viewer);
  const status = viewer.querySelector("p");
  const image = viewer.querySelector("img");
  const zoom = viewer.querySelector(".viewer-image");
  const viewport = viewer.querySelector(".viewer-scroll");
  const controller = new AbortController();
  let url;
  viewer.onclose = ()=>{
    controller.abort();
    if(url) URL.revokeObjectURL(url);
    viewer.remove();
  };
  viewer.onclick = event=>{
    if(event.target===viewer || event.target===viewport || event.target.closest(".viewer-close")) viewer.close();
  };
  zoom.onclick = ()=>{
    const width = image.clientWidth;
    const enlarged = zoom.classList.toggle("zoomed");
    image.style.width = enlarged ? Math.max(image.naturalWidth,width*2)+"px" : "";
    zoom.setAttribute("aria-label",enlarged?"Zoom out":"Zoom in");
    viewport.scrollLeft = (viewport.scrollWidth-viewport.clientWidth)/2;
    viewport.scrollTop = (viewport.scrollHeight-viewport.clientHeight)/2;
  };
  viewer.showModal();
  try {
    if(!file) {
      const response = await fetch("backend/auth.php?original=1",{signal:controller.signal});
      if(response.ok) file = await response.blob();
      else if(response.status!==404) throw new Error();
    }
    if(!viewer.open) return;
    if(file) {
      url = URL.createObjectURL(file);
      image.src = url;
    } else {
      image.src = "data:image/jpeg;base64,"+thumbnail;
    }
    await image.decode();
    status.textContent = file ? "" : "Only the cropped photo is available. Upload the original to see it in full.";
    zoom.hidden = false;
  } catch {
    status.textContent = "Could not load this photo. Close and try again.";
  }
}

function openProfile() {
  const panel = $("#profile");
  const user = authState.user;
  let photo, original;
  panel.innerHTML = `
    <div class="profile-bar"><h2 id="profile-title">My profile</h2>
      <button aria-label="Close profile" type="button">&times;</button></div>
    <form id="profile-details">
      <div class="photo-tools">
        <input id="photo-file" type="file" accept="image/jpeg,image/png,image/webp" hidden>
        <button type="button" class="photo-preview" aria-describedby="photo-help"></button>
        <button type="button" id="remove-photo" title="Remove photo" aria-label="Remove photo">&times;</button>
        <button type="button" id="choose-photo" title="Import photo" aria-label="Import photo">
          <svg class="ui-icon" aria-hidden="true" viewBox="0 0 24 24">
            <path d="M3 6h4l2-3h6l2 3h4a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z"/>
            <circle cx="12" cy="13" r="4"/>
          </svg>
        </button>
      </div>
      <small id="photo-help">Drop a photo here or use the camera.<br>JPG, PNG or WebP up to 5 MB.</small>
      <p class="profile-meta">@${escapeText(user.username)} &middot; ${escapeText($("#account-role").textContent)}</p>
      <label>Full name<input name="name" autocomplete="name" maxlength="70" required></label>
      <button class="red" type="submit">Save profile</button>
      <p role="status"></p>
    </form>
    <details><summary>Change password</summary>
      <form id="profile-password">
        <input type="hidden" name="username" autocomplete="username">
        <label>Current password<input type="password" name="currentPassword" autocomplete="current-password" required></label>
        <label>New password<input type="password" name="newPassword" autocomplete="new-password" minlength="12" maxlength="72" required></label>
        <label>Confirm new password<input type="password" name="confirmPassword" autocomplete="new-password" minlength="12" maxlength="72" required></label>
        <p>Use at least 12 characters and at most 72 bytes. Other sessions will be signed out.</p>
        <button type="submit" class="red">Update password</button>
        <p role="status"></p>
      </form>
    </details>
    <button id="logout" type="button">Sign out</button>
    <p id="logout-error" role="alert"></p>`;
  const details = $("#profile-details");
  const passwords = $("#profile-password");
  const picker = $("#photo-file");
  const remove = $("#remove-photo");
  const name = details.elements.namedItem("name");
  name.value = user.name;
  passwords.elements.username.value = user.username;
  const frame = $(".photo-tools");
  const photoButton = $(".photo-preview");
  const controls = panel.querySelectorAll("button,input");
  let saving = false;
  function busy(value) {
    saving = value;
    controls.forEach(c=>c.disabled=value);
  }
  function showThumbnail(value) {
    photoButton.innerHTML = avatarMarkup(value);
    remove.hidden = !value;
    photoButton.title = value ? "View full photo" : "Import photo";
    photoButton.setAttribute("aria-label",photoButton.title);
    photoButton.setAttribute("aria-haspopup","dialog");
  }
  showThumbnail(user.photo);
  photoButton.onclick = ()=>{
    if(remove.hidden) picker.click();
    else viewProfilePhoto(original,photo || user.photo);
  };
  $("#logout").onclick = async ()=>{
    busy(true);
    try {
      await signOut();
    } catch(error) {
      $("#logout-error").textContent = error.message;
    } finally {
      busy(false);
    }
  };
  $(".profile-bar button").onclick = ()=>panel.close();
  panel.onclose = ()=>panel.replaceChildren();
  $("#choose-photo").onclick = ()=>picker.click();
  function preview(value,file) {
    photo = value;
    original = file;
    showThumbnail(value);
    picker.value = "";
    details.querySelector("[role=status]").textContent = "Save your profile to apply this change.";
  }
  remove.onclick = ()=>{
    preview(null);
    photoButton.focus();
  };
  picker.onchange = ()=>importPhoto(picker.files[0]);
  frame.ondragover = event=>{
    event.preventDefault();
    if(!saving) frame.classList.add("dragging");
  };
  frame.ondragleave = event=>{
    if(!frame.contains(event.relatedTarget)) frame.classList.remove("dragging");
  };
  frame.ondrop = event=>{
    event.preventDefault();
    frame.classList.remove("dragging");
    importPhoto(event.dataTransfer.files[0]);
  };
  async function importPhoto(file) {
    if(!file || saving) return;
    busy(true);
    try {
      const result = await squarePhoto(file);
      if(details.isConnected) preview(result,file);
    } catch(error) {
      picker.value = "";
      details.querySelector("[role=status]").textContent = error instanceof DOMException ? "Unable to read this image." : error.message;
    } finally {
      busy(false);
    }
  }
  panel.oncancel = e=>{if(saving) e.preventDefault();};
  panel.onsubmit = async event=>{
    event.preventDefault();
    if(saving) return;
    const password = event.target===passwords;
    const status = event.target.querySelector("[role=status]");
    const fields = passwords.elements;
    const payload = password ? {action:"changePassword",currentPassword:fields.currentPassword.value,
      newPassword:fields.newPassword.value,confirmPassword:fields.confirmPassword.value}
      : {action:"updateProfile",name:name.value.trim(),photo};
    if(password && payload.newPassword!==payload.confirmPassword) {
      status.textContent = "Passwords do not match.";
      return;
    }
    busy(true);
    status.textContent = "Saving…";
    try {
      const headers = {"X-CSRF-Token":authState.csrfToken};
      let body;
      if(!password && original) {
        body = new FormData();
        for(const [key,value] of Object.entries(payload)) body.append(key,value);
        body.append("original",original);
      } else {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify(payload);
      }
      const response = await fetch("backend/auth.php",{method:"POST",headers,body});
      const result = await response.json();
      if(!response.ok) throw new Error(result.error);
      if(password) {
        authState.csrfToken = result.csrfToken;
        passwords.reset();
        status.textContent = "Password changed.";
      } else {
        user.name = name.value = result.name;
        user.photo = result.photo;
        photo = original = undefined;
        updateAvatar();
        status.textContent = "Profile saved.";
      }
    } catch(error) {
      status.textContent = error.message || "Unable to confirm the change.";
    } finally {
      busy(false);
    }
  };
  panel.showModal();
  panel.scrollTop = 0;
}
