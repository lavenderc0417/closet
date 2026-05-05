document.addEventListener('DOMContentLoaded', () => {
  // Delete confirmation
  document.querySelectorAll('.delete-form').forEach(form => {
    form.addEventListener('submit', (e) => {
      if (!confirm('Are you sure you want to DELETE this item? This cannot be undone.')) {
        e.preventDefault();
      }
    });
  });

  // Category filter pills
  const filterPills = document.querySelectorAll('.filter-pill');
  const productCards = document.querySelectorAll('.product-card');

  if (filterPills.length > 0) {
    filterPills.forEach(pill => {
      pill.addEventListener('click', () => {
        filterPills.forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        const filter = pill.dataset.filter;

        productCards.forEach(card => {
          if (filter === 'all' || card.dataset.category === filter) {
            card.classList.remove('hidden');
          } else {
            card.classList.add('hidden');
          }
        });
      });
    });
  }

  // Image gallery / carousel
  const mainImg = document.getElementById('galleryMainImg');
  const thumbs = document.querySelectorAll('.gallery-thumb');
  const prevBtn = document.querySelector('.gallery-prev');
  const nextBtn = document.querySelector('.gallery-next');
  const indexDisplay = document.getElementById('galleryIndex');

  if (mainImg && thumbs.length > 1) {
    let current = 0;

    function showImage(index) {
      if (index < 0) index = thumbs.length - 1;
      if (index >= thumbs.length) index = 0;
      current = index;
      mainImg.src = thumbs[current].dataset.src;
      thumbs.forEach(t => t.classList.remove('active'));
      thumbs[current].classList.add('active');
      if (indexDisplay) indexDisplay.textContent = current + 1;
    }

    thumbs.forEach(thumb => {
      thumb.addEventListener('click', () => showImage(parseInt(thumb.dataset.index)));
    });

    if (prevBtn) prevBtn.addEventListener('click', () => showImage(current - 1));
    if (nextBtn) nextBtn.addEventListener('click', () => showImage(current + 1));

    document.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') showImage(current - 1);
      if (e.key === 'ArrowRight') showImage(current + 1);
    });
  }

  // Checkout: toggle delivery address field and update total
  const deliveryRadios = document.querySelectorAll('input[name="deliveryMethod"]');
  const addressGroup = document.getElementById('addressGroup');
  const deliveryFeeRow = document.getElementById('deliveryFeeRow');
  const orderTotal = document.getElementById('orderTotal');
  const subtotalInput = document.getElementById('subtotalValue');
  const freeDeliveryInput = document.getElementById('freeDeliveryValue');
  const addressField = document.getElementById('deliveryAddress');

  if (deliveryRadios.length && addressGroup) {
    const subtotal = parseFloat(subtotalInput.value);
    const freeDelivery = freeDeliveryInput.value === 'true';

    function updateCheckout() {
      const method = document.querySelector('input[name="deliveryMethod"]:checked').value;
      const isDelivery = method === 'delivery';

      addressGroup.style.display = isDelivery ? 'block' : 'none';
      if (addressField) addressField.required = isDelivery;

      if (deliveryFeeRow) {
        deliveryFeeRow.style.display = isDelivery ? 'flex' : 'none';
      }

      if (orderTotal) {
        let fee = 0;
        if (isDelivery && !freeDelivery) fee = 5;
        orderTotal.textContent = '$' + (subtotal + fee).toFixed(2);
      }
    }

    deliveryRadios.forEach(radio => radio.addEventListener('change', updateCheckout));
    updateCheckout();
  }
});
