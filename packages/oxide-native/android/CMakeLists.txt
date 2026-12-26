cmake_minimum_required(VERSION 3.13)

set(archive "${CMAKE_CURRENT_BINARY_DIR}/liboxide_app.a")
# Rust側の変更と依存関係はCargoに判定させる。
add_custom_target(oxide_rust
  COMMAND node "${CMAKE_CURRENT_SOURCE_DIR}/../scripts/android.js" "${ANDROID_ABI}" "${archive}"
  WORKING_DIRECTORY "${PROJECT_ROOT_DIR}/.."
  BYPRODUCTS "${archive}"
  VERBATIM
)

add_library(oxide_native OBJECT OxideNative.cpp)
add_dependencies(oxide_native oxide_rust)
target_include_directories(oxide_native PUBLIC .)
target_compile_reactnative_options(oxide_native PRIVATE)
target_link_libraries(oxide_native react_codegen_OxideNativeSpec "${archive}" log dl)
