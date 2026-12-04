const status = document.querySelector('#copy-status');
const preview = document.querySelector('#screenshot-preview');

if (typeof preview?.showModal === 'function') {
  const image = preview.querySelector('img');
  for (const link of document.querySelectorAll('.screenshot-link')) {
    link.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      image.alt = link.querySelector('img').alt;
      image.src = link.href;
      preview.showModal();
    });
  }
}

if (navigator.clipboard?.writeText) {
  for (const command of document.querySelectorAll('.command')) {
    const button = document.createElement('button');
    const name = command.querySelector('h3').textContent;
    button.type = 'button';
    button.textContent = 'Copy';
    button.setAttribute('aria-label', `Copy ${name} install command`);
    command.append(button);

    let reset;
    button.addEventListener('click', async () => {
      clearTimeout(reset);
      try {
        await navigator.clipboard.writeText(command.querySelector('code').textContent);
        button.textContent = 'Copied';
        status.textContent = `${name} install command copied.`;
      } catch {
        button.textContent = 'Copy failed';
        status.textContent = 'Copy failed. Select the command and copy it manually.';
      }
      reset = setTimeout(() => { button.textContent = 'Copy'; }, 2200);
    });
  }
}
