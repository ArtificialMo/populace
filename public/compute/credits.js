const status = document.querySelector("#status");
const contributors = document.querySelector("#contributors");
const params = new URLSearchParams(location.search);
const pageValue = params.get("page");
const page = /^\d{1,5}$/.test(pageValue ?? "") ? Math.max(1, Number(pageValue)) : 1;
const postValue = params.get("post");
const post = /^\d{1,6}$/.test(postValue ?? "") ? Number(postValue) : 0;
const postQuery = post > 0 ? `&post=${post}` : "";

if (post) document.querySelector("#title").textContent = `Thanks for testing Post #${String(post).padStart(3, "0")}.`;

function showLink(id, pageNumber) {
  const link = document.querySelector(id);
  link.href = `/compute/credits/?page=${pageNumber}${postQuery}`;
  link.hidden = false;
}

try {
  const response = await fetch(`/v1/credits?page=${page}${postQuery}`);
  if (!response.ok) throw new Error("Credits unavailable");
  const data = await response.json();
  for (const { name, tag, tests } of data.contributors) {
    const item = document.createElement("li");
    const identity = document.createElement("span");
    const nickname = document.createElement("bdi");
    const count = document.createElement("span");
    nickname.textContent = name;
    identity.append(nickname, ` · ${tag}`);
    count.textContent = `${tests.toLocaleString()} ${tests === 1 ? "test" : "tests"}`;
    item.append(identity, count);
    contributors.append(item);
  }
  status.textContent = data.contributors.length ? "" : page > 1 ? "No more credits."
    : post ? "No volunteer test credits for this post yet." : "No public credits yet.";
  if (page > 1) showLink("#previous", page - 1);
  if (data.more) showLink("#next", page + 1);
} catch {
  status.textContent = "Credits are unavailable. Try again in a moment.";
}
